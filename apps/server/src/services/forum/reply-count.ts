// How many replies a thread says it has: every reply that shows, at any depth.
import { FORUM_DELETED, ForumCommentModel, ForumThreadModel } from "@hype/db";

import type { ClientSession, ObjectId } from "./mongo";

/**
 * The top-level comments that are off the page while replies under them are
 * left: deleted ones, and ones that went with the account of their author
 * (#6447). Those replies stay in the database as they were, but their branch
 * does not show. In one thread, in several, or in the whole forum.
 */
export async function goneComments(
	threadId?: ObjectId | { $in: ObjectId[] },
	session: ClientSession | null = null
): Promise<ObjectId[]> {
	const scope = threadId ? { threadId } : {};
	const deleted = await ForumCommentModel.find({
		deleted: { $in: [FORUM_DELETED.author, FORUM_DELETED.admin] },
		parentId: null,
		...scope,
	})
		.select({ _id: 1 })
		.session(session)
		.lean<{ _id: ObjectId }[]>();
	const answered = await ForumCommentModel.distinct("parentId", {
		deleted: FORUM_DELETED.none,
		parentId: { $ne: null },
		...scope,
	}).session(session);
	const parents = answered.filter(Boolean) as unknown as ObjectId[];
	// Ids only, so the `_id` index answers and no comment is read for it.
	const there = await ForumCommentModel.find({ _id: { $in: parents } })
		.select({ _id: 1 })
		.session(session)
		.lean<{ _id: ObjectId }[]>();
	const kept = new Set(there.map((comment) => String(comment._id)));
	return [
		...deleted.map((comment) => comment._id),
		...parents.filter((id) => !kept.has(String(id))),
	];
}

/**
 * The replies of a thread that show: not deleted, and not under a top-level
 * comment that is gone (its whole branch is off the page).
 */
export async function countReplies(
	threadId: ObjectId,
	session: ClientSession | null = null
): Promise<number> {
	const shown = { deleted: FORUM_DELETED.none, threadId };
	const gone = await goneComments(threadId, session);
	const all = await ForumCommentModel.countDocuments(shown).session(session);
	if (gone.length === 0) {
		return all;
	}
	const hidden = await ForumCommentModel.countDocuments({
		...shown,
		parentId: { $in: gone },
	}).session(session);
	return all - hidden;
}

/** Sets a thread's reply count, for when a reply goes or comes back. */
export async function settleReplyCount(
	threadId: ObjectId,
	session: ClientSession
): Promise<void> {
	const commentCount = await countReplies(threadId, session);
	await ForumThreadModel.updateOne(
		{ _id: threadId },
		{ $set: { commentCount } },
		{ session }
	);
}
