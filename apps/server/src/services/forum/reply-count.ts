// How many replies a thread says it has: every reply that shows, at any depth.
import { FORUM_DELETED, ForumCommentModel, ForumThreadModel } from "@hype/db";

import type { ClientSession, ObjectId } from "./mongo";

/**
 * The deleted top-level comments of a thread, or of several. The replies under
 * them stay in the database as they were, but their branch is off the page.
 */
export async function goneComments(
	threadId: ObjectId | { $in: ObjectId[] },
	session: ClientSession | null = null
): Promise<ObjectId[]> {
	const gone = await ForumCommentModel.find({
		deleted: { $in: [FORUM_DELETED.author, FORUM_DELETED.admin] },
		parentId: null,
		threadId,
	})
		.select({ _id: 1 })
		.session(session)
		.lean<{ _id: ObjectId }[]>();
	return gone.map((comment) => comment._id);
}

/**
 * The replies of a thread that show: not deleted, and not under a top-level
 * comment that is (its whole branch is off the page).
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
