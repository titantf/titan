// When something last happened in a thread: its place in Recent Activity.
import { FORUM_DELETED, ForumCommentModel, ForumThreadModel } from "@hype/db";

import type { ClientSession, ObjectId } from "./mongo";

/**
 * Sets a thread's last activity to its newest reply that is not deleted, or
 * to the thread itself: the rule of the nightly reindex (./maintenance.ts),
 * for when a reply goes or comes back.
 */
export async function settleLastActivity(
	threadId: ObjectId,
	session: ClientSession
): Promise<void> {
	const thread = await ForumThreadModel.findById(threadId)
		.select({ createdAt: 1 })
		.session(session)
		.lean<{ createdAt: Date }>();
	if (!thread) {
		return;
	}
	const newest = await ForumCommentModel.findOne({
		deleted: FORUM_DELETED.none,
		threadId,
	})
		.select({ createdAt: 1 })
		.sort({ createdAt: -1 })
		.hint({ threadId: 1, deleted: 1, createdAt: 1 })
		.session(session)
		.lean<{ createdAt: Date }>();
	const lastActivityAt =
		newest && newest.createdAt > thread.createdAt
			? newest.createdAt
			: thread.createdAt;
	await ForumThreadModel.updateOne(
		{ _id: threadId },
		{ $set: { lastActivityAt } },
		{ session }
	);
}
