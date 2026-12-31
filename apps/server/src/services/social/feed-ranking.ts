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
import type { FeedChoice } from "@hype/contracts/feed-kinds";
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
	"authorId authorSteamId commentCount createdAt guildId kind likeCount payload.gamemode refId repostOfId";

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
	repostOfId?: ObjectIdT | null;
}

/** Likes and comments as one number. */
const reactions = (post: Pick<PoolPost, "commentCount" | "likeCount">) =>
	(post.likeCount ?? 0) + COMMENT_WEIGHT * (post.commentCount ?? 0);

const REACTED = {
	$or: [{ likeCount: { $gt: 0 } }, { commentCount: { $gt: 0 } }],
};

/** A part of the window: from `$gte` on, up to where the part before began. */
interface Span {
	$gte: Date;
	$lt?: Date;
}

/** The newest `limit` posts of a part of the window that match `clause`. */
const pool = (
	{ filter, options }: FeedFilter,
	clause: Record<string, unknown> | null,
	limit: number,
	createdAt: Span
) =>
	PostModel.find(
		{
			...filter,
			// The feed filter has an $and of its own for guild members.
			...(clause
				? { $and: [...((filter.$and as object[] | undefined) ?? []), clause] }
				: {}),
			createdAt,
		},
		POOL_FIELDS,
		options
	)
		.sort("-createdAt -_id")
		.limit(limit)
		.lean<PoolPost[]>();

/** `pool` part by part: never more than `max` posts over all of them. */
function poolOf(
	visible: FeedFilter,
	clause: Record<string, unknown> | null,
	max: number
) {
	let left = max;
	return async (span: Span): Promise<PoolPost[]> => {
		if (left === 0) {
			return [];
		}
		const posts = await pool(visible, clause, left, span);
		left -= posts.length;
		return posts;
	};
}

/**
 * The posts to rank, read from the newest part of the window on. `ranked`
 * looks no further back than the first window that holds enough of them, so
 * the older posts are not read at all then.
 */
async function overWindows(
	read: (span: Span) => Promise<PoolPost[]>,
	now: Date
): Promise<PoolPost[]> {
	const posts: PoolPost[] = [];
	let before: Date | undefined;
	for (const days of WINDOW_DAYS) {
		const since = new Date(now.getTime() - days * DAY_MS);
		const span = { $gte: since, ...(before ? { $lt: before } : {}) };
		// biome-ignore lint/performance/noAwaitInLoops: an older part is read only when the newer ones hold too few
		posts.push(...(await read(span)));
		if (posts.length >= ENOUGH) {
			break;
		}
		before = since;
	}
	return posts;
}

/** Only the first row that shows a post: the post itself or a repost of it. */
function oncePerPost(posts: PoolPost[]): PoolPost[] {
	const seen = new Set<string>();
	return posts.filter((post) => {
		const id = String(post.repostOfId ?? post._id);
		const first = !seen.has(id);
		seen.add(id);
		return first;
	});
}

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
	const best = posts
		.filter((_, i) => (ages[i] ?? 0) <= days * DAY_MS)
		.map((post) => ({ post, rank: rank(post) }))
		.sort(
			(a, b) =>
				b.rank - a.rank ||
				b.post.createdAt.getTime() - a.post.createdAt.getTime() ||
				String(b.post._id).localeCompare(String(a.post._id))
		)
		.map(({ post }) => post);
	return oncePerPost(best)
		.slice(0, RANKED_MAX)
		.map((post) => post._id);
}

/**
 * Trending: the same order for everyone, public posts only. Narrowed to whom
 * a player follows or to their guild (`viewer`), it is that player's own.
 */
export async function rankTrending(
	choice?: FeedChoice,
	viewer: Viewer | null = null,
	now = new Date()
): Promise<ObjectIdT[]> {
	const visible = await feedFilter({ choice, scope: "trending" }, viewer);
	const posts = await overWindows(poolOf(visible, REACTED, TRENDING_POOL), now);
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
	choice?: FeedChoice,
	now = new Date()
): Promise<ObjectIdT[]> {
	const me = new mongoose.Types.ObjectId(viewer.id);
	const [visible, followed, guilds, plays] = await Promise.all([
		feedFilter({ choice, scope: "foryou" }, viewer),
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
	const nearIn = poolOf(visible, close, CLOSE_POOL);
	const openIn = poolOf(visible, null, OPEN_POOL);
	const headStart = new Map<string, number>();
	const hours = (post: PoolPost) =>
		(headStart.get(String(post._id)) ?? 0) +
		Math.min(POPULAR_HOURS_MAX, 2 * Math.log2(1 + reactions(post)));
	const posts = await overWindows(async (span) => {
		const [near, open] = await Promise.all([nearIn(span), openIn(span)]);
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
		for (const id of nearIds) {
			headStart.set(id, CLOSE_HOURS);
		}
		for (const post of others) {
			if (sharesServers(post)) {
				headStart.set(String(post._id), PLAYS_HOURS);
			}
		}
		return [...near, ...others].filter((post) => hours(post) > 0);
	}, now);
	return ranked(
		posts,
		(post) => post.createdAt.getTime() + hours(post) * HOUR_MS,
		now
	);
}
