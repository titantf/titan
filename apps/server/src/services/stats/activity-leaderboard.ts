// Activity leaderboard (activity.php): top users by activity posts + forum
// threads, with the weighted social score. Reads the social and forum models.
import type { ActivityLeaderboard, ActivityRow } from "@hype/contracts/stats";
import {
	ForumCommentLikeModel,
	ForumCommentModel,
	ForumReactionModel,
	ForumSubscriptionModel,
	ForumThreadModel,
	mongoose,
	PostLikeModel,
	PostModel,
	PostSubscriptionModel,
	ProfileModel,
	ReplyModel,
} from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";

import { cached } from "./cache";
import {
	ACTIVITY_KEYS,
	type ActivityCounts,
	activityScore,
	emptyActivityCounts,
} from "./formulas";
import {
	addNameTags,
	assignRanks,
	type ProfileLean,
	playerRef,
	profilesByUserIds,
} from "./player-ref";
import { GLOBAL_SCOPE, inScope, type Scope } from "./scope";
import {
	countByUserField,
	countGiven,
	countLinkedGiven,
	countLinkedReceived,
	givenLinks,
	type LinkSpec,
	NOT_DELETED,
} from "./sources";

export const POST_LIKES: LinkSpec = {
	child: PostLikeModel,
	link: "postId",
	parent: PostModel,
	// Not the replies in the same collection (#1416).
	parentMatch: { postId: null },
};
export const COMMENT_LIKES: LinkSpec = {
	child: PostLikeModel,
	link: "postId",
	parent: ReplyModel,
	parentMatch: { postId: { $ne: null } },
};
export const POST_SUBSCRIPTIONS: LinkSpec = {
	child: PostSubscriptionModel,
	link: "postId",
	parent: PostModel,
};
export const THREAD_REACTIONS: LinkSpec = {
	child: ForumReactionModel,
	link: "threadId",
	parent: ForumThreadModel,
};
export const FORUM_COMMENT_LIKES: LinkSpec = {
	child: ForumCommentLikeModel,
	link: "commentId",
	parent: ForumCommentModel,
};
export const THREAD_SUBSCRIPTIONS: LinkSpec = {
	child: ForumSubscriptionModel,
	link: "threadId",
	parent: ForumThreadModel,
};

/** Every user with visible posts or threads, most first → user ids. */
async function rankedPosters(): Promise<string[]> {
	const [posts, threads] = await Promise.all([
		countByUserField(PostModel, "authorId", null, NOT_DELETED),
		countByUserField(ForumThreadModel, "authorId", null, NOT_DELETED),
	]);
	const totals = new Map(posts);
	for (const [id, n] of threads) {
		totals.set(id, (totals.get(id) ?? 0) + n);
	}
	return [...totals.entries()]
		.sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
		.map(([id]) => id);
}

/** Region and country boards share one poster list for this long. */
export const POSTER_DIRECTORY_TTL_MS = 5 * 60_000;
const DIRECTORY_CHUNK = 1000;
/** Posters whose profiles one read of the Global board asks for. */
const GLOBAL_CHUNK = 50;

/**
 * Every poster in board order with the country on their profile. Built once
 * for all region and country boards: the same two counts as the Global board
 * plus the posters' countries by `userId` (unique index), never a scan of the
 * profiles.
 */
function posterDirectory(): Promise<{ country: string; id: string }[]> {
	return cached("lb:activity:posters", POSTER_DIRECTORY_TTL_MS, async () => {
		// An author id that is not an ObjectId has no profile to read a country from.
		const ranked = (await rankedPosters()).filter(isObjectIdString);
		const chunks: mongoose.Types.ObjectId[][] = [];
		for (let i = 0; i < ranked.length; i += DIRECTORY_CHUNK) {
			chunks.push(
				ranked
					.slice(i, i + DIRECTORY_CHUNK)
					.map((id) => new mongoose.Types.ObjectId(id))
			);
		}
		const found = await Promise.all(
			chunks.map((userIds) =>
				ProfileModel.find({ userId: { $in: userIds } })
					.select({ country: 1, userId: 1 })
					.lean<{ country?: string; userId: mongoose.Types.ObjectId }[]>()
			)
		);
		const countries = new Map(
			found.flat().map((p) => [String(p.userId), p.country ?? ""])
		);
		return ranked
			.filter((id) => countries.has(id))
			.map((id) => ({ country: countries.get(id) ?? "", id }));
	});
}

/**
 * The first `limit` posters of everyone who have a profile: the threads of a
 * deleted account stay, and its place goes to the next player.
 */
async function topWithProfile(limit: number): Promise<string[]> {
	const ranked = (await rankedPosters()).filter(isObjectIdString);
	const ids: string[] = [];
	for (
		let start = 0;
		start < ranked.length && ids.length < limit;
		start += GLOBAL_CHUNK
	) {
		const chunk = ranked.slice(start, start + GLOBAL_CHUNK);
		// biome-ignore lint/performance/noAwaitInLoops: the next read is needed only when this one had too few
		const profiles = await profilesByUserIds(chunk);
		const known = new Set(profiles.map((p) => String(p.userId)));
		ids.push(...chunk.filter((id) => known.has(id)));
	}
	return ids.slice(0, limit);
}

/** Top `limit` users by visible posts + threads, of everyone or of a scope. */
async function topPosters(limit: number, scope: Scope): Promise<string[]> {
	if (scope.kind === "global") {
		return await topWithProfile(limit);
	}
	const directory = await posterDirectory();
	const ids: string[] = [];
	for (const poster of directory) {
		if (ids.length >= limit) {
			break;
		}
		if (inScope(scope, poster.country)) {
			ids.push(poster.id);
		}
	}
	return ids;
}

async function countersFor(
	ids: mongoose.Types.ObjectId[]
): Promise<Record<keyof ActivityCounts, Map<string, number>>> {
	// Posts and replies share one likes collection: read once, counted twice.
	const likes = givenLinks(POST_LIKES, ids);
	const likedOn = async (spec: LinkSpec) => countGiven(spec, await likes);
	const [
		posts,
		threads,
		comments,
		forumComments,
		subscribed,
		postLiked,
		commentLiked,
		postLikes,
		commentLikes,
		threadsSubscribed,
		threadsReacted,
		forumCommentLiked,
		forumThreadReactions,
		forumCommentLikes,
	] = await Promise.all([
		countByUserField(PostModel, "authorId", ids, NOT_DELETED),
		countByUserField(ForumThreadModel, "authorId", ids, NOT_DELETED),
		countByUserField(ReplyModel, "authorId", ids, NOT_DELETED),
		countByUserField(ForumCommentModel, "authorId", ids, NOT_DELETED),
		countLinkedGiven(POST_SUBSCRIPTIONS, ids),
		likedOn(POST_LIKES),
		likedOn(COMMENT_LIKES),
		countLinkedReceived(POST_LIKES, ids),
		countLinkedReceived(COMMENT_LIKES, ids),
		countLinkedGiven(THREAD_SUBSCRIPTIONS, ids),
		countLinkedGiven(THREAD_REACTIONS, ids),
		countLinkedGiven(FORUM_COMMENT_LIKES, ids),
		countLinkedReceived(THREAD_REACTIONS, ids),
		countLinkedReceived(FORUM_COMMENT_LIKES, ids),
	]);
	return {
		commentLiked,
		commentLikes,
		comments,
		forumCommentLiked,
		forumCommentLikes,
		forumComments,
		forumThreadReactions,
		postLiked,
		postLikes,
		posts,
		subscribed,
		threads,
		threadsReacted,
		threadsSubscribed,
	};
}

/**
 * Top `limit` users by posts + threads, ordered by the weighted score (legacy
 * DataTable default). A region or country `scope` takes the top posters of
 * that scope instead of everyone's.
 */
export async function activityLeaderboard(
	limit = 25,
	scope: Scope = GLOBAL_SCOPE
): Promise<ActivityLeaderboard> {
	const topIds = await topPosters(limit, scope);
	const profiles = await profilesByUserIds(topIds);
	const metrics = await countersFor(profiles.map((p) => p.userId));
	const byUser = new Map(profiles.map((p) => [p.userId.toHexString(), p]));
	const rows: ActivityRow[] = [];
	const cards: { player: ActivityRow["player"]; profile: ProfileLean }[] = [];
	for (const id of topIds) {
		const p = byUser.get(id);
		if (!p) {
			continue;
		}
		const counts = emptyActivityCounts();
		for (const key of ACTIVITY_KEYS) {
			counts[key] = metrics[key].get(id) ?? 0;
		}
		const row: ActivityRow = {
			...counts,
			player: playerRef(p),
			rank: 0,
			score: activityScore(counts),
		};
		rows.push(row);
		cards.push({ player: row.player, profile: p });
	}
	await addNameTags(cards);
	rows.sort((a, b) => b.score - a.score);
	const items = assignRanks(rows);
	return { available: true, items, rows: items };
}
