// What an account deletion does in the forum before the plans take the rows
// (../core/account-data/delete.ts). Threads stay without the name, replies go,
// and each thread counts its replies and knows its last one and its answer.
import {
	ForumCommentModel,
	ForumThreadModel,
	PollModel,
	PollOptionModel,
	PollVoteModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { Tally } from "../core/account-data/delete";
import { dropLostAnswer } from "./answer";
import { settleLastActivity } from "./last-activity";
import type { ObjectId } from "./mongo";
import { settleReplyCount } from "./reply-count";

/**
 * Delete every reply of the player and settle its thread in the same
 * transaction (#6447). One thread at a time: a run that stops half-way goes on
 * with the threads that are left. Returns how many replies went.
 */
export async function eraseReplies(userId: ObjectId): Promise<number> {
	const threads = await ForumCommentModel.distinct("threadId", {
		authorId: userId,
	});
	let erased = 0;
	for (const threadId of threads) {
		// biome-ignore lint/performance/noAwaitInLoops: one small transaction after another
		erased += await withTransaction(async (session) => {
			const { deletedCount } = await ForumCommentModel.deleteMany(
				{ authorId: userId, threadId },
				{ session }
			);
			await settleReplyCount(threadId, session);
			await settleLastActivity(threadId, session);
			await dropLostAnswer(threadId, session);
			return deletedCount;
		});
	}
	return erased;
}

/**
 * Delete the polls under the player's activity posts, which go too, with their
 * options and votes. The poll of a forum thread stays with the thread (#6446);
 * an imported one may not name its thread yet, so the threads are asked.
 */
export async function erasePostPolls(userId: ObjectId): Promise<number> {
	const rows = await PollModel.find(
		{ threadId: null, userId },
		{ _id: 1 }
	).lean<{ _id: ObjectId }[]>();
	const polls = rows.map(({ _id }) => _id);
	if (polls.length === 0) {
		return 0;
	}
	const inThreads = await ForumThreadModel.distinct("pollId", {
		authorId: userId,
		pollId: { $in: polls },
	});
	const stay = new Set(inThreads.map(String));
	const ids = polls.filter((id) => !stay.has(String(id)));
	// The polls last: a retry finds the options and votes by them.
	await PollVoteModel.deleteMany({ pollId: { $in: ids } });
	await PollOptionModel.deleteMany({ pollId: { $in: ids } });
	const { deletedCount } = await PollModel.deleteMany({ _id: { $in: ids } });
	return deletedCount;
}

/** Both steps of a deletion; one that failed is named in `tally.failed`. */
export async function eraseForumContent(
	userId: ObjectId,
	tally: Pick<Tally, "deleted" | "failed">
): Promise<void> {
	const steps = [
		["forum_comments", eraseReplies],
		["polls", erasePostPolls],
	] as const;
	for (const [collection, erase] of steps) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one collection at a time keeps the load low
			const erased = await erase(userId);
			if (erased > 0) {
				tally.deleted[collection] = erased;
			}
		} catch {
			tally.failed.push(collection);
		}
	}
}
