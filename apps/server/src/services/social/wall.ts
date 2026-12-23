// Profile wall comments (load_profile_comments, post_profile_comment; delete
// is new).

import { hasRole } from "@hype/auth";
import { plainItemMentions } from "@hype/contracts/item-mentions";
import { PROFILE_COMMENT_MAX_LENGTH } from "@hype/contracts/social";
import { DELETED, mongoose, ProfileCommentModel } from "@hype/db";
import { createdIsoOf } from "@hype/db/lib/created-at";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withTransaction } from "@hype/db/lib/tx";
import { cleanText } from "../../lib/sanitize";
import { shownRole } from "../../lib/staff-buttons";
import { withFolds } from "../support/reported-comments";
import { type AuthorSummary, loadAuthors, unknownAuthor } from "./authors";
import { assertNotBlocked, blockedIdsOf, notByBlocked } from "./block-checks";
import { loadContentRenderContext, renderContentHtml } from "./content-text";
import { emptyContent, socialForbidden, socialNotFound } from "./errors";
import { isObjectIdString } from "./ids";
import { assertItemsShareable } from "./item-share";
import { notify } from "./notify";
import { canViewProfile, loadProfileDoc } from "./profiles";
import {
	authorLabel,
	type DeleteOptions,
	deletedFields,
	isStaffRemoval,
	logStaffDelete,
	removalXp,
} from "./removal";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

export interface WallComment {
	author: AuthorSummary;
	canDelete: boolean;
	createdAt: string;
	html: string;
	id: string;
}

interface WallLean {
	_id: ObjectIdT;
	authorId: ObjectIdT;
	createdAt: Date;
	/** Imported from the legacy site (its text may still be raw). */
	legacyId?: unknown;
	legacyTextFixedAt?: Date | null;
	message?: string;
	targetId: ObjectIdT;
}

async function serializeWall(docs: WallLean[], viewer: Viewer | null) {
	const [authors, text] = await Promise.all([
		loadAuthors(docs.map((d) => d.authorId)),
		loadContentRenderContext(docs),
	]);
	const moderator = Boolean(viewer && hasRole(shownRole(viewer.role), "mod"));
	return docs.map((d) => {
		const authorId = String(d.authorId);
		return {
			author: authors.get(authorId) ?? unknownAuthor(authorId),
			canDelete: Boolean(
				viewer &&
					(viewer.id === authorId ||
						viewer.id === String(d.targetId) ||
						moderator)
			),
			createdAt: createdIsoOf(d),
			html: renderContentHtml(d, text),
			id: String(d._id),
		};
	});
}

/** load_profile_comments.php (cursor-paginated, newest first). */
export async function listWallComments(
	steamId: string,
	viewer: Viewer | null,
	cursor: string | undefined,
	limit: number
) {
	const profile = await loadProfileDoc(steamId);
	if (!canViewProfile(profile, viewer)) {
		throw socialForbidden("This profile is private.");
	}
	const docs = await ProfileCommentModel.find({
		deleted: DELETED.visible,
		targetId: profile.userId,
		...cursorFilter(cursor, "createdAt", -1),
		// Players the viewer blocked are left out (#216).
		...notByBlocked("authorId", await blockedIdsOf(viewer?.id)),
	})
		.sort("-createdAt -_id")
		.limit(limit + 1)
		.lean();
	const page = cursorPage(docs, limit, (d) => ({ id: d._id, v: d.createdAt }));
	return {
		items: await withFolds(
			"profile_comment",
			await serializeWall(page.items, viewer),
			viewer?.id ?? null
		),
		nextCursor: page.nextCursor,
	};
}

/** post_profile_comment.php: comment on a wall + notify the owner. */
export async function addWallComment(
	viewer: Viewer & { steamId: string },
	steamId: string,
	rawContent: string
): Promise<WallComment> {
	const content = cleanText(rawContent, PROFILE_COMMENT_MAX_LENGTH);
	if (!content) {
		throw emptyContent();
	}
	const profile = await loadProfileDoc(steamId);
	if (!canViewProfile(profile, viewer)) {
		throw socialForbidden("This profile is private.");
	}
	if (String(profile.userId) !== viewer.id) {
		await assertNotBlocked(viewer.id, profile.userId);
	}
	await assertItemsShareable(viewer.id, content);
	const authorId = new ObjectId(viewer.id);
	const created = await ProfileCommentModel.create({
		authorId,
		authorSteamId: viewer.steamId,
		message: content,
		targetId: profile.userId,
		targetSteamId: profile.steamId,
	});
	if (String(profile.userId) !== viewer.id) {
		await notify([
			{
				message: `${viewer.name} posted a comment on your profile: "${plainItemMentions(content).slice(0, 200)}"`,
				payload: {
					commentId: String(created._id),
					href: `/u/${profile.steamId}?tab=comments`,
				},
				recipientId: profile.userId,
				senderId: authorId,
				title: "New Comment",
				type: "social.profile_comment",
			},
		]);
	}
	const [serialized] = await serializeWall([created.toObject()], viewer);
	if (!serialized) {
		throw new Error("Comment serialisation failed");
	}
	return serialized;
}

/**
 * Delete a wall comment: author or profile owner (deleted=1), or staff
 * (deleted=2, written to the staff log). Legacy had no delete.
 */
export async function deleteWallComment(
	viewer: Viewer,
	commentId: string,
	options: DeleteOptions = {}
): Promise<number> {
	if (!isObjectIdString(commentId)) {
		throw socialNotFound("Comment not found");
	}
	const comment = await ProfileCommentModel.findOne({
		_id: commentId,
		deleted: DELETED.visible,
	}).lean();
	if (!comment) {
		throw socialNotFound("Comment not found");
	}
	const asStaff = isStaffRemoval(viewer, options);
	const isAuthor = String(comment.authorId) === viewer.id;
	const isOwner = String(comment.targetId) === viewer.id;
	const moderator = hasRole(viewer.role, "mod");
	if (!(isAuthor || isOwner || moderator)) {
		throw socialForbidden("You cannot delete this comment");
	}
	const state =
		(isAuthor || isOwner) && !asStaff ? DELETED.author : DELETED.admin;
	const removed = await withTransaction(async (session) => {
		const res = await ProfileCommentModel.updateOne(
			{ _id: comment._id, deleted: DELETED.visible },
			{ $set: deletedFields(viewer, state, options) },
			{ session }
		);
		if (res.modifiedCount === 1 && state === DELETED.admin) {
			await logStaffDelete(
				viewer,
				`profile comment ${String(comment._id)} by ${authorLabel(comment.authorSteamId, comment.authorId)} on the profile of "${comment.targetSteamId || String(comment.targetId)}"`,
				options,
				session
			);
			return true;
		}
		return false;
	});
	if (removed) {
		await removalXp(viewer, "wall", comment._id, comment);
	}
	return state;
}
