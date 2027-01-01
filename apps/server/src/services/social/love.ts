// "Temperature of Love" event reward (legacy temperatureoflove_dailylike.php):
// once a day, authors of activity posts created in the last 24 h receive
// 5 gems per like on those posts. Each post is rewarded at most once
// (Post.loveRewardedAt), so re-running the job never double-pays. A run after
// a missed day also pays the posts of that day (`loveWindow`).
import { DELETED, type mongoose, PostModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { credit } from "@hype/db/lib/wallet";

import { Failures } from "../../lib/failures";
import { notify } from "./notify";

export const LOVE_GEMS_PER_LIKE = 5;
export const LOVE_WINDOW_MS = 86_400_000;
/** The event ran in February (Valentine's); the cron only pays for then (UTC month index). */
export const LOVE_EVENT_MONTH = 1;

/** Posts created from `from`, up to but not including `to`. */
export interface LoveWindow {
	from: Date;
	to?: Date;
}

/**
 * The posts a scheduled run at `now` pays: the last 24 hours, or everything
 * since the last run that finished (`paidUntil`) when that is longer ago.
 * Never posts from after February, so the first run of March pays the rest of
 * the last day. Null when there is nothing of the event to pay.
 */
export function loveWindow(
	now: Date,
	paidUntil?: Date | null
): LoveWindow | null {
	const starts = Date.UTC(now.getUTCFullYear(), LOVE_EVENT_MONTH, 1);
	const ends = Date.UTC(now.getUTCFullYear(), LOVE_EVENT_MONTH + 1, 1);
	if (now.getTime() < starts) {
		return null;
	}
	const dayAgo = now.getTime() - LOVE_WINDOW_MS;
	const from = Math.max(
		// The first run of February pays the 24 hours before it, as every run.
		starts - LOVE_WINDOW_MS,
		Math.min(paidUntil?.getTime() ?? dayAgo, dayAgo)
	);
	const to = Math.min(now.getTime(), ends);
	return from < to ? { from: new Date(from), to: new Date(to) } : null;
}

export interface LoveRunResult {
	authors: number;
	gems: number;
	likes: number;
}

interface AuthorPosts {
	_id: mongoose.Types.ObjectId;
	likes: number;
	postIds: mongoose.Types.ObjectId[];
}

/** Pay one author for the posts that were not paid yet; null when none is left. */
function payAuthor(
	group: AuthorPosts,
	now: Date
): Promise<{ gems: number; likes: number } | null> {
	return withTransaction(async (session) => {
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
					message: `You have received ${gems} gems for ${likes} post ${likes === 1 ? "like" : "likes"}. Spread the love and give a heart on posts that other users have created as well!`,
					payload: { href: "/bank/history" },
					recipientId: group._id,
					title: "Temperature of Love Rewards",
					type: "social.temperature_of_love",
				},
			],
			session
		);
		return { gems, likes };
	});
}

/**
 * Pays every author with likes in the window. One who fails does not stop the
 * others; the call throws after them, so the next run reads these days again.
 */
export async function rewardTemperatureOfLove(
	now = new Date(),
	{ from, to }: LoveWindow = { from: new Date(now.getTime() - LOVE_WINDOW_MS) }
): Promise<LoveRunResult> {
	const groups = await PostModel.aggregate<AuthorPosts>([
		{
			$match: {
				authorId: { $exists: true, $ne: null },
				createdAt: { $gte: from, ...(to ? { $lt: to } : {}) },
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
	const failures = new Failures();
	const result: LoveRunResult = { authors: 0, gems: 0, likes: 0 };
	for (const group of groups) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per author keeps failures isolated
		const paid = await failures.run(
			{ action: "social.love_reward_failed", userId: String(group._id) },
			() => payAuthor(group, now)
		);
		if (paid) {
			result.authors += 1;
			result.gems += paid.gems;
			result.likes += paid.likes;
		}
	}
	failures.throwIfAny("authors did not get their gems");
	return result;
}
