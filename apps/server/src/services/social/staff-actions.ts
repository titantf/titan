// Staff console actions on activity posts, feed comments and profile wall
// comments: remove with a reason (through the same delete services the site
// uses) and restore what staff removed.
import type {
	StaffContentKind,
	StaffContentRow,
} from "@hype/contracts/staff-content";
import {
	GuestbookPostModel,
	type mongoose,
	PostModel,
	ReplyModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../admin/logs";
import { adminXpRemovalRestored } from "../admin-xp/hooks-site";
import {
	alreadyRemoved,
	assertCanModerateAuthor,
	assertCanUndoRemoval,
	assertRestorable,
	authorRole,
	REMOVAL,
	StaffContentError,
	type StaffModerator,
} from "../staff-content/shared";
import { deleteComment } from "./comments";
import { authorLabel, type DeleteOptions, deletePost } from "./removal";
import {
	CONTENT_NOUN,
	findStaffContent,
	getStaffContentRow,
	type StaffContentDoc,
} from "./staff-content";
import type { Viewer } from "./viewer";
import { deleteWallComment } from "./wall";

const notFound = (kind: StaffContentKind) =>
	new StaffContentError(
		404,
		"NOT_FOUND",
		`This ${CONTENT_NOUN[kind]} does not exist.`
	);

async function loadContent(kind: StaffContentKind, id: string) {
	const doc = await findStaffContent(kind, id);
	if (!doc) {
		throw notFound(kind);
	}
	return doc;
}

const authorOf = async (doc: StaffContentDoc) =>
	doc.authorId
		? { id: String(doc.authorId), role: await authorRole(doc.authorId) }
		: null;

async function rowOf(
	kind: StaffContentKind,
	id: string,
	actor: StaffModerator
) {
	const row = await getStaffContentRow(kind, id, actor);
	if (!row) {
		throw notFound(kind);
	}
	return row;
}

/** The existing delete service of each kind (one delete path for site and console). */
const DELETE: Record<
	StaffContentKind,
	(viewer: Viewer, id: string, options: DeleteOptions) => Promise<number>
> = {
	comment: deleteComment,
	post: deletePost,
	wall: deleteWallComment,
};

/**
 * `POST /api/social/staff/content/:kind/:id/remove`: deleted = 2 with who,
 * when and why. Refuses the actor's own content (the site's delete is for
 * that), content of an equal or higher role (root excepted) and content that
 * is already removed (409 ALREADY_REMOVED). Counters and the staff log are
 * handled by the delete service.
 */
export async function staffRemoveContent(
	actor: StaffModerator,
	kind: StaffContentKind,
	id: string,
	reason: string
): Promise<StaffContentRow> {
	const doc = await loadContent(kind, id);
	if ((doc.deleted ?? REMOVAL.visible) !== REMOVAL.visible) {
		throw alreadyRemoved();
	}
	assertCanModerateAuthor(
		actor,
		await authorOf(doc),
		"This is yours. Delete it on the site instead."
	);
	const viewer: Viewer = {
		id: String(actor.id),
		name: actor.name,
		role: actor.role,
	};
	await DELETE[kind](viewer, id, { reason, staff: actor });
	return rowOf(kind, id, actor);
}

const RESTORE = {
	$set: { deleted: REMOVAL.visible },
	$unset: { deletedAt: 1, deletedById: 1, deletedReason: 1 },
} as const;

/** Flip a staff-removed row back to visible; false when it was not in that state. */
async function restoreRow(
	kind: StaffContentKind,
	id: string,
	session: mongoose.ClientSession
): Promise<boolean> {
	const filter = { _id: id, deleted: REMOVAL.staff };
	let res: { modifiedCount: number };
	if (kind === "post") {
		res = await PostModel.updateOne(filter, RESTORE, { session });
	} else if (kind === "comment") {
		res = await ReplyModel.updateOne(filter, RESTORE, { session });
	} else {
		res = await GuestbookPostModel.updateOne(filter, RESTORE, { session });
	}
	return res.modifiedCount === 1;
}

/**
 * `POST /api/social/staff/content/:kind/:id/restore`: only what staff removed
 * (deleted = 2) comes back; a delete by the author stays (409
 * REMOVED_BY_AUTHOR). Same role rule as removing, and a removal made by a
 * higher role is not undone by a lower one. A restored comment counts again
 * on its post and on the comment it answers.
 */
export async function staffRestoreContent(
	actor: StaffModerator,
	kind: StaffContentKind,
	id: string,
	reason: string
): Promise<StaffContentRow> {
	const doc = await loadContent(kind, id);
	assertRestorable(doc.deleted);
	assertCanModerateAuthor(
		actor,
		await authorOf(doc),
		"This is yours. Ask another staff member to restore it."
	);
	assertCanUndoRemoval(actor, await authorRole(doc.deletedById));
	await withTransaction(async (session) => {
		if (!(await restoreRow(kind, id, session))) {
			throw new StaffContentError(409, "NOT_REMOVED", "This is not removed.");
		}
		if (kind === "comment" && doc.postId) {
			await PostModel.updateOne(
				{ _id: doc.postId },
				{ $inc: { commentCount: 1 } },
				{ session }
			);
			if (doc.inReplyToId) {
				await ReplyModel.updateOne(
					{ _id: doc.inReplyToId },
					{ $inc: { commentCount: 1 } },
					{ session }
				);
			}
		}
		await logStaffAction(
			actor,
			`restored ${CONTENT_NOUN[kind]} ${id} by ${authorLabel(doc.authorSteamId, doc.authorId)} (removed by staff -> visible) reason: ${reason}`,
			{ session }
		);
	});
	// The removal was wrong: its admin XP goes back (#1164).
	await adminXpRemovalRestored(kind, id);
	return rowOf(kind, id, actor);
}
