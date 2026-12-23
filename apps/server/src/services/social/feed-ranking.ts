// The order of the ranked feeds (#507). Both read a bounded pool of recent
// posts and look back further only when the last week holds too few.
//
// Trending: posts with at least one like or comment. A comment counts as
// three likes, and the sum halves with every day of age. The site stores no
// views per post, so views do not count.
//
// For You: posts the viewer has a reason to see (they follow the author,
// share the guild or the servers with them, or other players reacted), newest
// first, each reason giving the post a head start of some hours.
import type { PostKind } from "@hype/db";
import { GuildMemberModel, mongoose, PostModel } from "@hype/db";

import { type FeedFilter, feedFilter, guildsOf } from "./feed-filter";
import { playedOn, playsOf, raidIsTheirs } from "./feed-plays";
import { followingFeedAuthors } from "./follow-lists";
import { GUILD_NEWS_KINDS } from "./moment-posts";
import type { Viewer } from "./viewer";

type ObjectIdT = mongoose.Types.ObjectId;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
/** The window grows until it holds a page of posts. */
const WINDOW_DAYS = [7, 30, 90] as const;
const LONGEST_MS = WINDOW_DAYS[2] * DAY_MS;
const ENOUGH = 25;
/** Posts in one ranked feed; Recent has the rest. */
export const RANKED_MAX = 500;
const TRENDING_POOL = 2000;
const CLOSE_POOL = 500;
const OPEN_POOL = 1000;
const GUILDMATES_MAX = 500;

const HALF_LIFE_MS = DAY_MS;
const COMMENT_WEIGHT = 3;
/** Head starts, in hours. */
const CLOSE_HOURS = 12;
const PLAYS_HOURS = 4;
const POPULAR_HOURS_MAX = 8;

const POOL_FIELDS =
	"authorId authorSteamId commentCount createdAt guildId kind likeCount payload.gamemode refId";

interface PoolPost {
	_id: ObjectIdT;
	authorId?: ObjectIdT | null;
	authorSteamId?: string | null;
	commentCount?: number;
	createdAt: Date;
	guildId?: ObjectIdT | null;
	kind: PostKind;
	likeCount?: number;
	payload?: { gamemode?: unknown } | null;
	refId?: string | null;
}

/** Likes and comments as one number. */
const reactions = (post: Pick<PoolPost, "commentCount" | "likeCount">) =>
	(post.likeCount ?? 0) + COMMENT_WEIGHT * (post.commentCount ?? 0);

const REACTED = {
	$or: [{ likeCount: { $gt: 0 } }, { commentCount: { $gt: 0 } }],
};

/** The newest `limit` posts of the longest window that match `clause`. */
const pool = (
	{ filter, options }: FeedFilter,
	clause: Record<string, unknown> | null,
	limit: number,
	now: Date
) =>
	PostModel.find(
		{
			...filter,
			// The feed filter has an $and of its own for guild members.
			...(clause
				? { $and: [...((filter.$and as object[] | undefined) ?? []), clause] }
				: {}),
			createdAt: { $gte: new Date(now.getTime() - LONGEST_MS) },
		},
		POOL_FIELDS,
		options
	)
		.sort("-createdAt -_id")
		.limit(limit)
		.lean<PoolPost[]>();

/** Best first; equal ranks newest first, so the order is always the same. */
function ranked(
	posts: PoolPost[],
	rank: (post: PoolPost) => number,
	now: Date
): ObjectIdT[] {
	const ages = posts.map((post) => now.getTime() - post.createdAt.getTime());
	const days =
		WINDOW_DAYS.find(
			(d) => ages.filter((age) => age <= d * DAY_MS).length >= ENOUGH
		) ?? WINDOW_DAYS[2];
	return posts
		.filter((_, i) => (ages[i] ?? 0) <= days * DAY_MS)
		.map((post) => ({ post, rank: rank(post) }))
		.sort(
			(a, b) =>
				b.rank - a.rank ||
				b.post.createdAt.getTime() - a.post.createdAt.getTime() ||
				String(b.post._id).localeCompare(String(a.post._id))
		)
		.slice(0, RANKED_MAX)
		.map(({ post }) => post._id);
}

/** Trending: the same order for everyone, public posts only. */
export async function rankTrending(now = new Date()): Promise<ObjectIdT[]> {
	const visible = await feedFilter({ scope: "trending" }, null);
	const posts = await pool(visible, REACTED, TRENDING_POOL, now);
	return ranked(
		posts,
		(post) =>
			reactions(post) *
			0.5 ** ((now.getTime() - post.createdAt.getTime()) / HALF_LIFE_MS),
		now
	);
}

/** For You: what is close to this viewer, and what others reacted to. */
export async function rankForYou(
	viewer: Viewer,
	now = new Date()
): Promise<ObjectIdT[]> {
	const me = new mongoose.Types.ObjectId(viewer.id);
	const [visible, followed, guilds, plays] = await Promise.all([
		feedFilter({ scope: "foryou" }, viewer),
		followingFeedAuthors(viewer),
		guildsOf(viewer),
		playsOf(me, now),
	]);
	const guildmates = guilds.length
		? await GuildMemberModel.find({ guildId: { $in: guilds } }, "userId")
				.limit(GUILDMATES_MAX)
				.lean<{ userId: ObjectIdT }[]>()
		: [];
	const authors = [...followed, ...guildmates.map((member) => member.userId)];
	const close = {
		$or: [
			{ authorId: { $in: authors } },
			{ guildId: { $in: guilds } },
			{
				kind: { $in: [...GUILD_NEWS_KINDS] },
				refId: { $in: guilds.map(String) },
			},
		],
	};
	const [near, open] = await Promise.all([
		pool(visible, close, CLOSE_POOL, now),
		pool(visible, null, OPEN_POOL, now),
	]);
	const nearIds = new Set(near.map((post) => String(post._id)));
	const others = open.filter((post) => !nearIds.has(String(post._id)));
	const alsoPlays = await playedOn(
		plays.serverIds,
		[...new Set(others.flatMap((post) => post.authorSteamId ?? []))],
		now
	);
	const sharesServers = (post: PoolPost) =>
		post.kind === "daily_raid"
			? raidIsTheirs(post.payload?.gamemode, plays.names)
			: Boolean(post.authorSteamId && alsoPlays.has(post.authorSteamId));
	const headStart = new Map<string, number>(
		near.map((post) => [String(post._id), CLOSE_HOURS])
	);
	for (const post of others) {
		if (sharesServers(post)) {
			headStart.set(String(post._id), PLAYS_HOURS);
		}
	}
	const hours = (post: PoolPost) =>
		(headStart.get(String(post._id)) ?? 0) +
		Math.min(POPULAR_HOURS_MAX, 2 * Math.log2(1 + reactions(post)));
	return ranked(
		[...near, ...others].filter((post) => hours(post) > 0),
		(post) => post.createdAt.getTime() + hours(post) * HOUR_MS,
		now
	);
}
