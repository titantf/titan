// Likes and follows of activity posts, and the guards the comment likes share
// (one retry on a duplicate key, one "New Like" per liker and target a day).
import {
	mongoose,
	NotificationModel,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { guildPostAudience, inAudience } from "../guilds/post-access";
import { claimDaily, type DailyReward } from "./daily";
import { notify } from "./notify";
import { getVisiblePost } from "./posts";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** Don't re-send "New Like" for the same (liker, target) within this window (anti like/unlike spam). */
export const LIKE_NOTIFY_WINDOW_MS = 86_400_000;

/** Retry once on a duplicate-key race (unique (target,user) indexes). */
export async function retryOnDuplicate<T>(fn: () => Promise<T>): Promise<T> {
	try {
		return await fn();
	} catch (error) {
		if ((error as { code?: number }).code === 11_000) {
			return fn();
		}
		throw error;
	}
}

export async function recentlyNotified(
	recipientId: ObjectIdT,
	senderId: ObjectIdT,
	type: string,
	targetId: string
) {
	return Boolean(
		await NotificationModel.exists({
			createdAt: { $gte: new Date(Date.now() - LIKE_NOTIFY_WINDOW_MS) },
			"payload.targetId": targetId,
			recipientId,
			senderId,
			type,
		})
	);
}

export interface LikeResult {
	likeCount: number;
	liked: boolean;
	reward: DailyReward | null;
}

/**
 * like_post.php as an idempotent set: `liked=true` adds the like (no-op if it
 * exists), `false` removes it. Counter maintained in the same transaction.
 */
export async function setPostLike(
	viewer: Viewer & { steamId: string },
	postId: string,
	liked: boolean
): Promise<LikeResult> {
	const post = await getVisiblePost(postId, viewer, "write");
	const userId = new ObjectId(viewer.id);
	const { changed, likeCount } = await retryOnDuplicate(() =>
		withTransaction(async (session) => {
			const existing = await PostLikeModel.findOne({ postId: post._id, userId })
				.session(session)
				.lean();
			if (liked === Boolean(existing)) {
				const current = await PostModel.findById(post._id, null, {
					...WITH_GUILD_ONLY,
					...WITH_GUESTBOOK,
				})
					.session(session)
					.select("likeCount")
					.lean();
				return { changed: false, likeCount: current?.likeCount ?? 0 };
			}
			if (liked) {
				await PostLikeModel.create(
					[{ postId: post._id, steamId: viewer.steamId, userId }],
					{ session }
				);
			} else {
				await PostLikeModel.deleteOne({ postId: post._id, userId }).session(
					session
				);
			}
			const updated = await PostModel.findOneAndUpdate(
				{ _id: post._id },
				{ $inc: { likeCount: liked ? 1 : -1 } },
				{ returnDocument: "after", session }
			)
				.select("likeCount")
				.lean();
			return { changed: true, likeCount: updated?.likeCount ?? 0 };
		})
	);
	let reward: DailyReward | null = null;
	if (changed && liked) {
		if (
			post.authorId &&
			String(post.authorId) !== viewer.id &&
			inAudience(await guildPostAudience(post), post.authorId) &&
			!(await recentlyNotified(post.authorId, userId, "social.like", postId))
		) {
			await notify([
				{
					message: `${viewer.name} liked your post.`,
					payload: { href: `/activity/${postId}`, postId, targetId: postId },
					recipientId: post.authorId,
					senderId: userId,
					title: "New Like",
					type: "social.like",
				},
			]);
		}
		// Nobody wrote a news post: liking one pays no daily task. Neither does
		// a guild-only post, where nobody outside the guild sees the like.
		if (post.kind !== "news" && !post.guildOnly) {
			reward = await claimDaily(viewer.id, "like");
		}
	}
	return { likeCount, liked, reward };
}

/** subscribe_post.php as an idempotent set. */
export async function setPostSubscription(
	viewer: Viewer & { steamId: string },
	postId: string,
	subscribed: boolean
): Promise<boolean> {
	const post = await getVisiblePost(postId, viewer, "write");
	const userId = new ObjectId(viewer.id);
	if (subscribed) {
		await PostSubscriptionModel.updateOne(
			{ postId: post._id, userId },
			{
				$setOnInsert: {
					createdAt: new Date(),
					postId: post._id,
					steamId: viewer.steamId,
					userId,
				},
			},
			{ upsert: true }
		).catch((error: { code?: number }) => {
			if (error.code !== 11_000) {
				throw error;
			}
		});
	} else {
		await PostSubscriptionModel.deleteOne({ postId: post._id, userId });
	}
	return subscribed;
}
