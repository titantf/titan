// A giveaway's comments (#467) are the feed's: the activity bridge mirrors
// every "casino.giveaway.created" activity into a system post, and the
// giveaway page shows that post's comment thread, with its replies, likes,
// pictures and moderation. No second comment store. A guild-only giveaway
// (#6337) has no activity: its post in the guild's feed names it itself.

import { ActivityModel, DELETED, PostModel, WITH_GUILD_ONLY } from "@hype/db";

import {
	ACTIVITY_REF_TYPE,
	type ActivityLean,
	mirrorBatch,
} from "../social/activity-bridge";
import { cached } from "../stats/cache";
import { ACTIVITY_TYPES } from "./common";

/** `refType` of a guild-only giveaway's post; its `refId` is the giveaway. */
export const GUILD_GIVEAWAY_REF = "GuildGiveaway";

const POST_TTL_MS = 5 * 60_000;
/** The activity is written with the giveaway: look this far around it. */
const AROUND_MS = 86_400_000;

const mirroredPost = (activityId: string) =>
	PostModel.findOne({ refId: activityId, refType: ACTIVITY_REF_TYPE })
		.select("deleted")
		.lean();

const guildPosts = (giveawayIds: string[]) => ({
	kind: "giveaway" as const,
	refId: { $in: giveawayIds },
	refType: GUILD_GIVEAWAY_REF,
});

async function findPostId(id: string, startedAt: Date): Promise<string | null> {
	const activity = await ActivityModel.findOne({
		createdAt: {
			$gte: new Date(startedAt.getTime() - AROUND_MS),
			$lte: new Date(startedAt.getTime() + AROUND_MS),
		},
		refId: id,
		type: ACTIVITY_TYPES.giveawayCreated,
		visibility: "public",
	})
		.select("actorId createdAt payload refId type")
		.lean<ActivityLean>();
	if (!activity) {
		return null;
	}
	const activityId = String(activity._id);
	let post = await mirroredPost(activityId);
	if (!post) {
		// Opened before the bridge's next run: mirror it now (idempotent).
		await mirrorBatch([activity]);
		post = await mirroredPost(activityId);
	}
	return post && (post.deleted ?? 0) === DELETED.visible
		? String(post._id)
		: null;
}

/**
 * The feed post that carries a giveaway's comments, or null when it has
 * none (no public activity, or the post was removed).
 */
export async function giveawayPostId(
	id: string,
	startedAt: Date,
	guildOnly = false
): Promise<string | null> {
	if (guildOnly) {
		const post = await PostModel.findOne(
			{ ...guildPosts([id]), deleted: DELETED.visible },
			{ _id: 1 },
			WITH_GUILD_ONLY
		).lean<{ _id: unknown }>();
		return post ? String(post._id) : null;
	}
	return await cached(`casino:giveaway-post:${id}`, POST_TTL_MS, () =>
		findPostId(id, startedAt)
	);
}

interface Commented {
	guildOnly?: boolean;
	id: string;
	startedAt: Date;
}

/** Comments by giveaway id, for the lists; one without any is not in the map. */
export async function giveawayCommentCounts(
	giveaways: readonly Commented[]
): Promise<ReadonlyMap<string, number>> {
	const [open, own] = await Promise.all([
		openCounts(giveaways.filter((g) => !g.guildOnly)),
		guildCounts(giveaways.filter((g) => g.guildOnly)),
	]);
	return new Map([...open, ...own]);
}

async function guildCounts(
	giveaways: readonly Commented[]
): Promise<ReadonlyMap<string, number>> {
	if (giveaways.length === 0) {
		return new Map();
	}
	const posts = await PostModel.find(
		{
			...guildPosts(giveaways.map((g) => g.id)),
			commentCount: { $gt: 0 },
			deleted: DELETED.visible,
		},
		{ commentCount: 1, refId: 1 },
		WITH_GUILD_ONLY
	).lean<{ commentCount: number; refId: string }[]>();
	return new Map(posts.map((post) => [post.refId, post.commentCount]));
}

async function openCounts(
	giveaways: readonly Commented[]
): Promise<ReadonlyMap<string, number>> {
	if (giveaways.length === 0) {
		return new Map();
	}
	const started = giveaways.map((g) => g.startedAt.getTime());
	const activities = await ActivityModel.find({
		createdAt: {
			$gte: new Date(Math.min(...started) - AROUND_MS),
			$lte: new Date(Math.max(...started) + AROUND_MS),
		},
		refId: { $in: giveaways.map((g) => g.id) },
		type: ACTIVITY_TYPES.giveawayCreated,
		visibility: "public",
	})
		.select("refId")
		.lean<{ _id: unknown; refId: string }[]>();
	if (activities.length === 0) {
		return new Map();
	}
	const giveawayOf = new Map(activities.map((a) => [String(a._id), a.refId]));
	const posts = await PostModel.find({
		commentCount: { $gt: 0 },
		deleted: DELETED.visible,
		refId: { $in: [...giveawayOf.keys()] },
		refType: ACTIVITY_REF_TYPE,
	})
		.select("commentCount refId")
		.lean<{ commentCount: number; refId: string }[]>();
	return new Map(
		posts.map((post) => [giveawayOf.get(post.refId) ?? "", post.commentCount])
	);
}
