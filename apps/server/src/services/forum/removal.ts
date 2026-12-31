// What the thread and comment deletes share: the fields written on the row,
// the staff log line and the message to the author. A `reason` comes from the
// staff console only.
import type { StaffThreadPatch } from "@hype/contracts/staff-content";
import { FORUM_DELETED, ForumCommentModel, NotificationModel } from "@hype/db";

import type { LogTarget } from "../admin/logs";
import { adminXpForRemoval } from "../admin-xp/hooks-site";
import type { ClientSession, ObjectId } from "./mongo";
import { quote, threadHref } from "./notify";
import type { Viewer } from "./shared";

/**
 * `$set` of a soft delete. The date is kept for every delete; the staff
 * member and the reason only for a staff removal (deleted = 2).
 */
export function forumDeletedFields(
	viewer: Viewer,
	deleted: number,
	reason?: string
) {
	const deletedAt = new Date();
	if (deleted !== FORUM_DELETED.admin) {
		return { deleted, deletedAt };
	}
	return {
		deleted,
		deletedAt,
		deletedById: viewer.id,
		...(reason ? { deletedReason: reason } : {}),
	};
}

/**
 * Staff log line of a staff delete: with a reason it came from the staff
 * console, without one from the delete button on the site.
 */
export const forumDeleteAction = (what: string, reason?: string) =>
	reason
		? `removed ${what} (visible -> removed by staff) reason: ${reason}`
		: `deleted ${what}`;

/**
 * What the staff log keeps of a lock, pin, archive or category change, to
 * undo it: the `previous` values. Nothing when nothing changed.
 */
export const threadUpdateLog = (
	id: string,
	previous: StaffThreadPatch
): LogTarget | undefined =>
	Object.keys(previous).length > 0
		? {
				target: `thread:${id}`,
				undo: { id, kind: "thread-update", patch: previous },
			}
		: undefined;

/**
 * Takes the notifications of a deleted thread, or of one comment and the
 * replies under it, out of every inbox, as the feed does (#4427). An award and
 * the word that staff removed something stay.
 */
export async function dropNotices(
	threadId: ObjectId,
	session: ClientSession,
	commentId?: ObjectId
): Promise<void> {
	const replies = commentId
		? await ForumCommentModel.find({ parentId: commentId }, { _id: 1 })
				.session(session)
				.lean<{ _id: ObjectId }[]>()
		: [];
	const ids = [commentId, ...replies.map((reply) => reply._id)].map(String);
	await NotificationModel.deleteMany(
		{
			"payload.threadId": String(threadId),
			type: { $nin: ["forum.award", "forum.removed"] },
			...(commentId ? { "payload.commentId": { $in: ids } } : {}),
		},
		{ session }
	);
}

/**
 * In the transaction of a staff removal: the author hears what is gone
 * (#4229), also when they muted the thread. Who removed it and why stay in
 * the staff log. The bell only: staff may remove many at once.
 */
export async function tellRemoved(
	viewer: Viewer,
	removed: {
		authorId: ObjectId;
		/** Set for a reply. */
		commentId?: ObjectId;
		threadId: ObjectId;
		threadTitle: string;
	},
	session: ClientSession
): Promise<void> {
	const { authorId, commentId, threadId, threadTitle } = removed;
	if (String(authorId) === viewer.id) {
		return;
	}
	const what = commentId ? "reply in" : "thread";
	await NotificationModel.create(
		[
			{
				category: "forum",
				message: `Your ${what} "${quote(threadTitle)}" was removed by a moderator.`,
				payload: {
					href: threadHref(threadId, commentId),
					threadId: String(threadId),
				},
				push: false,
				recipientId: authorId,
				title: commentId ? "Reply Removed" : "Thread Removed",
				type: "forum.removed",
			},
		],
		{ session }
	);
}

/**
 * After a delete commits: a staff removal (deleted = 2) pays the staff member
 * admin XP once (#1164, services/admin-xp/hooks-site.ts). Never throws.
 */
export async function removalXp(
	viewer: Viewer,
	deleted: number,
	kind: "forum_comment" | "forum_thread",
	doc: { _id: unknown; authorId?: unknown; steamId?: string | null }
): Promise<void> {
	if (deleted !== FORUM_DELETED.admin) {
		return;
	}
	await adminXpForRemoval({
		author: {
			steamId: doc.steamId ?? null,
			userId: doc.authorId ? String(doc.authorId) : null,
		},
		id: String(doc._id),
		kind,
		staffId: viewer.id,
	});
}
