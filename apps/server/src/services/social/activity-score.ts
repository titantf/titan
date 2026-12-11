// Legacy profile Activity Score: weighted counts of feed and forum activity.
import type { mongoose } from "@hype/db";
import {
	CommentLikeModel,
	CommentModel,
	DELETED,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
} from "@hype/db";

import { forumActivityCounts } from "./profile-extras";

type ObjectIdT = mongoose.Types.ObjectId;

/** Legacy Activity Score weights. */
export const ACTIVITY_WEIGHTS = {
	commentLiked: 1,
	commentLikes: 2.5,
	comments: 1,
	forumCommentLiked: 2,
	forumCommentLikes: 0.1,
	forumComments: 1,
	forumThreadReactions: 0.2,
	postLiked: 2,
	postLikes: 5,
	posts: 10,
	subscribed: 0.2,
	threads: 20,
	threadsReacted: 0.4,
	threadsSubscribed: 2,
} as const;
export type ActivityCounts = Record<keyof typeof ACTIVITY_WEIGHTS, number>;

export const activityScore = (counts: ActivityCounts): number =>
	Math.round(
		(Object.keys(ACTIVITY_WEIGHTS) as (keyof ActivityCounts)[]).reduce(
			(sum, key) => sum + counts[key] * ACTIVITY_WEIGHTS[key],
			0
		)
	);

export async function activityCounts(
	userId: ObjectIdT
): Promise<ActivityCounts> {
	const [
		posts,
		comments,
		received,
		commentsReceived,
		subscribedIds,
		likedIds,
		commentLikedIds,
	] = await Promise.all([
		PostModel.countDocuments({ authorId: userId, deleted: DELETED.visible }),
		CommentModel.countDocuments({ authorId: userId, deleted: DELETED.visible }),
		PostModel.aggregate<{ n: number }>([
			{ $match: { authorId: userId, deleted: DELETED.visible } },
			{ $group: { _id: null, n: { $sum: "$likeCount" } } },
		]),
		CommentModel.aggregate<{ n: number }>([
			{ $match: { authorId: userId, deleted: DELETED.visible } },
			{ $group: { _id: null, n: { $sum: "$likeCount" } } },
		]),
		PostSubscriptionModel.find({ userId }).distinct("postId"),
		PostLikeModel.find({ userId }).distinct("postId"),
		CommentLikeModel.find({ userId }).distinct("commentId"),
	]);
	const [subscribed, postLiked, commentLiked] = await Promise.all([
		PostModel.countDocuments({
			_id: { $in: subscribedIds },
			deleted: DELETED.visible,
		}),
		PostModel.countDocuments({
			_id: { $in: likedIds },
			deleted: DELETED.visible,
		}),
		CommentModel.countDocuments({
			_id: { $in: commentLikedIds },
			deleted: DELETED.visible,
		}),
	]);
	const forum = await forumActivityCounts(userId);
	return {
		...forum,
		commentLiked,
		commentLikes: commentsReceived[0]?.n ?? 0,
		comments,
		postLiked,
		postLikes: received[0]?.n ?? 0,
		posts,
		subscribed,
	};
}
