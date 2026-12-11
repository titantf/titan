// The moderators' decisions: hide or restore a post or a comment, or delete
// a comment for good. Each decision resolves the open reports on its target.
// Callers pass a moderator (requireModerator); these never check a client
// field.

import type {
	DeleteResult,
	ModeratorDeleteInput,
	ReportState,
	VisibilityInput,
	VisibilityResult,
} from "@hype/contracts/tf2-trading/moderation";
import { MAX_MODERATION_REASON } from "@hype/contracts/tf2-trading/moderation";
import type { Tf2CommentDoc, Tf2PostDoc, Tf2ReportDoc } from "@hype/db";
import {
	Tf2TradeCommentModel,
	Tf2TradePostModel,
	Tf2TradeReportModel,
} from "@hype/db";
import type { TradingActor } from "../access";
import { requireModerator } from "../access";
import { markDeleted, setCommentHidden } from "../comments/comment-service";
import { assertPlainText, notFound } from "../errors";
import { assertMaxLength } from "../limits";
import { asFilter } from "../posts/post-store";

/** Closes the open reports on one target with the moderator's decision. */
async function resolveReports(
	targetId: unknown,
	moderator: TradingActor,
	state: Exclude<ReportState, "open">,
	now: Date
): Promise<number> {
	const resolved = await Tf2TradeReportModel.updateMany(
		asFilter<Tf2ReportDoc>({ state: "open", targetId }),
		{ $set: { resolvedAt: now, resolvedBy: moderator.userId, state } }
	);
	return resolved.modifiedCount;
}

function reasonOf(input: VisibilityInput): string | null {
	const reason = input.reason ?? "";
	assertMaxLength(reason, MAX_MODERATION_REASON, "reason");
	assertPlainText(reason, "reason");
	return input.hidden ? reason : null;
}

/** A moderator hides or restores any post and resolves its open reports. */
export async function setPostVisibility(
	id: string,
	actor: TradingActor,
	input: VisibilityInput,
	now: Date
): Promise<VisibilityResult> {
	const moderator = requireModerator(actor); // SECURITY PASS: moderators only
	const hiddenReason = reasonOf(input);
	const post = await Tf2TradePostModel.findOneAndUpdate(
		asFilter<Tf2PostDoc>({ _id: id }),
		{
			$set: input.hidden
				? {
						hidden: true,
						hiddenAt: now,
						hiddenBy: moderator.userId,
						hiddenReason,
					}
				: { hidden: false, hiddenAt: null, hiddenBy: null, hiddenReason: null },
		},
		{ returnDocument: "after" }
	).lean<Tf2PostDoc>();
	if (!post) {
		throw notFound("Post");
	}
	return {
		hidden: post.hidden,
		hiddenReason: post.hiddenReason,
		id: post._id.toString(),
		resolvedReports: await resolveReports(
			post._id,
			moderator,
			input.hidden ? "hidden" : "kept",
			now
		),
	};
}

/** A moderator hides or restores a comment and resolves its open reports. */
export async function setCommentVisibility(
	id: string,
	actor: TradingActor,
	input: VisibilityInput,
	now: Date
): Promise<VisibilityResult> {
	const moderator = requireModerator(actor); // SECURITY PASS: moderators only
	const comment = await setCommentHidden(
		id,
		moderator,
		input.hidden,
		reasonOf(input),
		now
	);
	return {
		hidden: comment.hidden,
		hiddenReason: comment.hiddenReason,
		id: comment._id.toString(),
		resolvedReports: await resolveReports(
			comment._id,
			moderator,
			input.hidden ? "hidden" : "kept",
			now
		),
	};
}

/** A moderator deletes a comment for good; the reason stays on the comment. */
export async function moderatorDeleteComment(
	id: string,
	actor: TradingActor,
	input: ModeratorDeleteInput,
	now: Date
): Promise<DeleteResult> {
	const moderator = requireModerator(actor); // SECURITY PASS: moderators only
	assertMaxLength(input.reason, MAX_MODERATION_REASON, "reason");
	assertPlainText(input.reason, "reason");
	const comment = await Tf2TradeCommentModel.findOne(
		asFilter<Tf2CommentDoc>({ _id: id, deleted: false })
	).lean<Tf2CommentDoc>();
	if (
		!(comment && (await markDeleted(comment, moderator, now, input.reason)))
	) {
		throw notFound("Comment");
	}
	return {
		id: comment._id.toString(),
		resolvedReports: await resolveReports(
			comment._id,
			moderator,
			"deleted",
			now
		),
	};
}
