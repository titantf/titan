// Thread reactions (legacy react_thread.php).
import type { ToggleReactionResponse } from "@hype/contracts/forum";
import { FORUM_SCORE, ForumReactionModel, ForumThreadModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { reactionGroups } from "./detail";
import { emoteExists } from "./emotes";
import { ForumError, isDuplicateKey } from "./errors";
import { Types } from "./mongo";
import { notifyForum } from "./notify";
import { claimDailyForumReward } from "./rewards";
import type { Viewer } from "./shared";
import { findThread } from "./shared";

/**
 * Toggle an emote reaction (legacy react_thread.php). Adding: +0.1 score,
 * notify the author, daily react reward (2 gems). Removing reverts the score,
 * so toggling can no longer inflate trending (legacy added 0.1 every call).
 */
export async function toggleReaction(
	viewer: Viewer & { name?: string },
	param: string,
	emoteId: string,
	/** Explicit target state (PUT — safe to retry); omitted → toggle. */
	desired?: boolean
): Promise<ToggleReactionResponse> {
	const thread = await findThread(param);
	if (!(await emoteExists(emoteId))) {
		throw new ForumError(400, "INVALID_EMOTE", "Unknown emote.");
	}
	const userId = new Types.ObjectId(viewer.id);
	const emote = new Types.ObjectId(emoteId);
	const key = { emoteId: emote, threadId: thread._id, userId };
	const outcome = await withTransaction(async (session) => {
		if (desired === true) {
			if (await ForumReactionModel.exists(key).session(session)) {
				return { reacted: true, reward: null };
			}
		} else {
			const removed = await ForumReactionModel.deleteOne(key, { session });
			if (removed.deletedCount > 0) {
				await ForumThreadModel.updateOne(
					{ _id: thread._id },
					{ $inc: { reactionCount: -1, score: -FORUM_SCORE.reaction } },
					{ session }
				);
				return { reacted: false, reward: null };
			}
			if (desired === false) {
				return { reacted: false, reward: null };
			}
		}
		await ForumReactionModel.create([key], { session });
		await ForumThreadModel.updateOne(
			{ _id: thread._id },
			{ $inc: { reactionCount: 1, score: FORUM_SCORE.reaction } },
			{ session }
		);
		await notifyForum(
			[
				{
					message: `${viewer.name ?? "Someone"} reacted to your thread.`,
					recipientId: thread.authorId,
					senderId: userId,
					threadId: thread._id,
					title: "New Reaction",
					type: "forum.reaction",
				},
			],
			session
		);
		const reward = await claimDailyForumReward(userId, "forumReact", {
			refId: String(thread._id),
			session,
		});
		return { reacted: true, reward };
	}).catch((error: unknown) => {
		if (isDuplicateKey(error)) {
			return { reacted: true, reward: null };
		}
		throw error;
	});
	return {
		...outcome,
		reactions: await reactionGroups(thread._id, viewer.id),
	};
}
