// An owner deletes their own post for good, with its comment thread and the
// bookmarks on it. A post a moderator hid, or one with an undecided report on
// it or on a comment under it, stays until the moderators are done with it:
// deleting must not be a way around a report.

import type {
	Tf2BookmarkDoc,
	Tf2CommentDoc,
	Tf2PostDoc,
	Tf2ReportDoc,
} from "@hype/db";
import {
	Tf2TradeBookmarkModel,
	Tf2TradeCommentModel,
	Tf2TradePostModel,
	Tf2TradeReportModel,
} from "@hype/db";

import type { TradingActor } from "../access";
import { notFound, POST_NAMES, Tf2TradingError } from "../errors";
import { asFilter } from "./post-store";

function underReview(post: Tf2PostDoc): Tf2TradingError {
	return new Tf2TradingError(
		409,
		"UNDER_REVIEW",
		`This ${POST_NAMES[post.kind].toLowerCase()} has a report the moderators have not decided yet; it cannot be deleted until they have`
	);
}

const openReports = (post: Tf2PostDoc) =>
	asFilter<Tf2ReportDoc>({ postId: post._id, state: "open" });

/**
 * Deletes `post`, which the caller loaded with loadOwnPost (so it is the
 * owner's). The delete itself is keyed on the owner and on the post still
 * being visible, so a moderator hiding it at the same moment wins.
 */
export async function deleteOwnPost(
	post: Tf2PostDoc,
	owner: TradingActor,
	now: Date
): Promise<{ deleted: true; id: string }> {
	if (post.hidden) {
		throw new Tf2TradingError(
			409,
			"POST_HIDDEN",
			"A moderator hid this post; it cannot be deleted"
		);
	}
	if (await Tf2TradeReportModel.exists(openReports(post))) {
		throw underReview(post);
	}
	const removed = await Tf2TradePostModel.deleteOne(
		asFilter<Tf2PostDoc>({
			_id: post._id,
			hidden: false,
			ownerId: owner.userId,
		})
	);
	if (removed.deletedCount === 0) {
		// Hidden or deleted between the load and this delete.
		throw notFound(POST_NAMES[post.kind]);
	}
	await Promise.all([
		Tf2TradeCommentModel.deleteMany(
			asFilter<Tf2CommentDoc>({ postId: post._id })
		),
		Tf2TradeBookmarkModel.deleteMany(
			asFilter<Tf2BookmarkDoc>({ postId: post._id })
		),
		// A report filed in the moment between the check and the delete has
		// nothing left to decide on; it leaves the queue marked as deleted.
		Tf2TradeReportModel.updateMany(openReports(post), {
			$set: { resolvedAt: now, state: "deleted" },
		}),
	]);
	return { deleted: true, id: post._id.toString() };
}
