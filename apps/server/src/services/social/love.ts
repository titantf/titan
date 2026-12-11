// "Temperature of Love" event reward (legacy temperatureoflove_dailylike.php):
// once a day, authors of activity posts created in the last 24 h receive
// 5 gems per like on those posts. Each post is rewarded at most once
// (Post.loveRewardedAt), so re-running the job never double-pays.
import type { mongoose } from "@hype/db";
import { DELETED, PostModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { notify } from "./notify";

export const LOVE_GEMS_PER_LIKE = 5;
export const LOVE_WINDOW_MS = 86_400_000;
/** The event ran in February (Valentine's); the cron only pays out then (UTC month index). */
export const LOVE_EVENT_MONTH = 1;

export const isLoveEventActive = (now = new Date()) =>
	now.getUTCMonth() === LOVE_EVENT_MONTH;

export interface LoveRunResult {
	authors: number;
	gems: number;
	likes: number;
}

export async function rewardTemperatureOfLove(
	now = new Date()
): Promise<LoveRunResult> {
	const since = new Date(now.getTime() - LOVE_WINDOW_MS);
	const groups = await PostModel.aggregate<{
		_id: mongoose.Types.ObjectId;
		likes: number;
		postIds: mongoose.Types.ObjectId[];
	}>([
		{
			$match: {
				authorId: { $exists: true, $ne: null },
				createdAt: { $gte: since },
				deleted: DELETED.visible,
				// A news bot's post has no author; the guard holds if one ever did.
				kind: { $ne: "news" },
				likeCount: { $gt: 0 },
				loveRewardedAt: { $exists: false },
			},
		},
		{
			$group: {
				_id: "$authorId",
				likes: { $sum: "$likeCount" },
				postIds: { $push: "$_id" },
			},
		},
	]);
	const result: LoveRunResult = { authors: 0, gems: 0, likes: 0 };
	for (const group of groups) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per author keeps failures isolated
		const paid = await withTransaction(async (session) => {
			const posts = await PostModel.find({
				_id: { $in: group.postIds },
				loveRewardedAt: { $exists: false },
			})
				.session(session)
				.select("likeCount")
				.lean();
			const likes = posts.reduce((sum, p) => sum + (p.likeCount ?? 0), 0);
			if (likes <= 0) {
				return null;
			}
			const claimed = await PostModel.updateMany(
				{
					_id: { $in: posts.map((p) => p._id) },
					loveRewardedAt: { $exists: false },
				},
				{ $set: { loveRewardedAt: now } },
				{ session }
			);
			if (claimed.modifiedCount !== posts.length) {
				throw new Error("Concurrent temperature-of-love run");
			}
			const gems = likes * LOVE_GEMS_PER_LIKE;
			await credit(group._id, "gems", gems, {
				meta: { posts: posts.length },
				reason: "social.temperature_of_love",
				session,
			});
			await notify(
				[
					{
						message: `You have received ${gems} gems for ${likes} post likes today. Spread the love and give a heart on posts that other users have created as well!`,
						recipientId: group._id,
						title: "Temperature of Love Rewards",
						type: "social.temperature_of_love",
					},
				],
				session
			);
			return { gems, likes };
		});
		if (paid) {
			result.authors += 1;
			result.gems += paid.gems;
			result.likes += paid.likes;
		}
	}
	return result;
}
