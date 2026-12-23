// Activity feed listing (load_posts / load_new_posts / load_user_posts /
// get_latest_postid).
import type { FeedScope } from "@hype/contracts/news";
import {
	DELETED,
	mongoose,
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
} from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { withFeedGuildRights } from "../guilds/posts";
import { feedFilter } from "./feed-filter";
import { isRanked, listRankedFeed } from "./feed-ranked";
import { listHomePins, showsHomePins } from "./home-pins";
import { displayablePostFilter } from "./post-visibility";
import {
	type FeedPost,
	POST_FIELDS,
	type PostLean,
	serializePosts,
} from "./posts";
import { type ThreadCard, threadsInWindow } from "./profile-extras";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

export interface FeedQuery {
	/** Only posts by this user (profile timeline). */
	authorId?: string;
	cursor?: string;
	limit: number;
	/**
	 * "all" (default), "users" (user posts only, legacy load_posts / rss),
	 * "news" (news bot posts only), "following" (posts by the viewer and the
	 * players they follow, like X; nothing when signed out), "guild" (the
	 * posts and the founding post of the viewer's guild), "trending" or
	 * "foryou" (ranked, see ./feed-ranking).
	 */
	scope?: FeedScope;
}

interface FeedPageResult {
	items: FeedPost[];
	nextCursor: string | null;
	threads: ThreadCard[];
}

/**
 * A page of the feed, and on the first page of For You, Trending and Recent
 * the posts staff pinned to home (`pinned`, newest pin first, #811). They may
 * be in `items` too, where the reader drops them.
 */
export async function listFeed(
	q: FeedQuery,
	viewer: Viewer | null
): Promise<FeedPageResult & { pinned: FeedPost[] }> {
	const [page, pinned] = await Promise.all([
		listFeedPage(q, viewer),
		showsHomePins(q) ? listHomePins(viewer) : Promise.resolve([]),
	]);
	return { ...page, pinned };
}

/**
 * Newest-first page with an opaque (createdAt, _id) cursor. Trending and For
 * You come in their own order (./feed-ranked); a profile timeline never does.
 */
async function listFeedPage(
	q: FeedQuery,
	viewer: Viewer | null
): Promise<FeedPageResult> {
	const { scope } = q;
	if (isRanked(scope) && !q.authorId) {
		return listRankedFeed({ cursor: q.cursor, limit: q.limit, scope }, viewer);
	}
	const { filter, options } = await feedFilter(q, viewer);
	const docs = await PostModel.find(
		{ ...filter, ...cursorFilter(q.cursor, "createdAt", -1) },
		POST_FIELDS,
		options
	)
		.sort("-createdAt -_id")
		.limit(q.limit + 1)
		.lean<PostLean[]>();
	const page = cursorPage(docs, q.limit, (d) => ({
		id: d._id,
		v: d.createdAt,
	}));
	// load_posts.php: interleave forum threads created in this page's time window
	// (main feed only). The client merges both lists by date.
	const oldest = page.items.at(-1)?.createdAt;
	const newest = q.cursor ? (page.items[0]?.createdAt ?? null) : null;
	const withThreads = !q.authorId && (q.scope ?? "all") === "all" && oldest;
	const [items, threads] = await Promise.all([
		serializePosts(page.items, viewer).then((posts) =>
			withFeedGuildRights(page.items, posts, viewer)
		),
		withThreads ? threadsInWindow(oldest, newest, viewer) : Promise.resolve([]),
	]);
	return { items, nextCursor: page.nextCursor, threads };
}

/**
 * Polling (`?after=<postId>`): posts created after the given post, newest
 * first (max 50). Replaces get_latest_postid + load_new_posts. Nothing for a
 * ranked scope: a new post has no place in it until it is opened again.
 */
export async function listFeedAfter(
	afterId: string,
	q: Pick<FeedQuery, "authorId" | "scope">,
	viewer: Viewer | null
): Promise<FeedPost[]> {
	const ranked = isRanked(q.scope) && !q.authorId;
	if (ranked || !ObjectId.isValid(afterId)) {
		return [];
	}
	// Only its date is read, so any post the reader has may be the anchor.
	const anchor = await PostModel.findById(afterId, "createdAt", {
		...WITH_GUILD_ONLY,
		...WITH_GUESTBOOK,
	}).lean();
	if (!anchor) {
		return [];
	}
	const { filter, options } = await feedFilter(q, viewer);
	const docs = await PostModel.find(
		{
			...filter,
			$or: [
				{ createdAt: { $gt: anchor.createdAt } },
				{ _id: { $gt: anchor._id }, createdAt: anchor.createdAt },
			],
		},
		POST_FIELDS,
		options
	)
		.sort("-createdAt -_id")
		.limit(50)
		.lean<PostLean[]>();
	return withFeedGuildRights(docs, await serializePosts(docs, viewer), viewer);
}

/** get_latest_postid.php equivalent. */
export async function latestPostId(): Promise<string | null> {
	const doc = await PostModel.findOne({
		deleted: DELETED.visible,
		...displayablePostFilter(),
	})
		.sort("-createdAt -_id")
		.select("_id")
		.lean();
	return doc ? String(doc._id) : null;
}
