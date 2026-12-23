// Interactions with a player's own posts and replies (#924): likes, comments,
// reposts, quotes and shares per UTC day, read from the rows themselves, so
// what was taken back or removed is gone here too. Their own don't count.
import {
	DELETED,
	type mongoose,
	PostInsightModel,
	PostLikeModel,
	PostModel,
	ReplyModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPLIES,
} from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

export const INTERACTIONS = [
	"likes",
	"comments",
	"reposts",
	"quotes",
	"shares",
] as const;
export type Interaction = (typeof INTERACTIONS)[number];

interface DayCount {
	_id: string | null;
	n: number;
}

export const PER_DAY: mongoose.PipelineStage = {
	$group: {
		_id: { $dateToString: { date: "$createdAt", format: "%Y-%m-%d" } },
		n: { $sum: 1 },
	},
};

/** Per interaction, how many on each day since `since`. */
export async function interactionDays(
	userId: ObjectId,
	since: string
): Promise<Record<Interaction, DayCount[]>> {
	const own = await PostModel.find(
		{ authorId: userId, deleted: DELETED.visible, kind: "user" },
		"_id postId",
		{ ...WITH_GUILD_ONLY, ...WITH_GUESTBOOK, ...WITH_REPLIES }
	).lean<{ _id: ObjectId; postId?: ObjectId | null }[]>();
	const all = own.map((p) => p._id);
	const posts = own.filter((p) => !p.postId).map((p) => p._id);
	const replies = own.filter((p) => p.postId).map((p) => p._id);
	const createdAt = { $gte: new Date(`${since}T00:00:00Z`) };
	const byOthers = {
		authorId: { $ne: userId },
		createdAt,
		deleted: DELETED.visible,
	};
	const [likes, comments, reposts, quotes, shares] = await Promise.all([
		PostLikeModel.aggregate<DayCount>([
			{ $match: { createdAt, postId: { $in: all }, userId: { $ne: userId } } },
			PER_DAY,
		]),
		ReplyModel.aggregate<DayCount>([
			{
				$match: {
					...byOthers,
					$or: [{ postId: { $in: posts } }, { inReplyToId: { $in: replies } }],
				},
			},
			PER_DAY,
		]),
		PostModel.aggregate<DayCount>([
			{ $match: { ...byOthers, repostOfId: { $in: all } } },
			PER_DAY,
		]),
		PostModel.aggregate<DayCount>([
			{ $match: { ...byOthers, quotedPostId: { $in: all } } },
			PER_DAY,
		]),
		PostInsightModel.aggregate<DayCount>([
			{
				$match: {
					authorId: userId,
					day: { $gte: since },
					kind: "share",
					postId: { $in: all },
				},
			},
			{ $group: { _id: "$day", n: { $sum: 1 } } },
		]),
	]);
	return { comments, likes, quotes, reposts, shares };
}
