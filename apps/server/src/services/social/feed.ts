// Activity feed listing (load_posts / load_new_posts / load_user_posts /
// get_latest_postid).
import { type FeedChoice, NO_FILTER } from "@hype/contracts/feed-kinds";
import type { FeedScope } from "@hype/contracts/news";
import {
	DELETED,
	mongoose,
	PostModel,
	WITH_GUESTBOOK,
	WITH_GUILD_ONLY,
	WITH_REPOSTS,
} from "@hype/db";
import {
	cursorFilter,
	cursorPage,
	decodeCursor,
	encodeCursor,
} from "@hype/db/lib/pagination";
import { closedGuestbooks } from "../guilds/post-access";
import { type FeedFilter, feedFilter } from "./feed-filter";
import { isRanked, listRankedFeed } from "./feed-ranked";
import { resolveReposts, type ShownRow, serializeRows } from "./feed-reposts";
import { listHomePins, showsHomePins } from "./home-pins";
import { POST_FIELDS, type PostLean } from "./post-fields";
import { displayablePostFilter } from "./post-visibility";
import type { FeedPost } from "./posts";
import {
	type ThreadCard,
	threadsInWindow,
	type WindowThreads,
} from "./profile-extras";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;
type ObjectIdT = mongoose.Types.ObjectId;

/** Pages read in a row while every one of them shows nothing. */
const EMPTY_PAGES_MAX = 5;
/** New posts in one answer to `?after=`. */
const AFTER_MAX = 50;
/** No id is higher: a cursor with it starts with every row of its moment. */
const LAST_ID = "f".repeat(24);
/** Reads on with the rows of this moment, then the older ones. */
export const cursorAt = (time: Date): string => encodeCursor(time, LAST_ID);
const NO_THREADS: WindowThreads = { cut: null, threads: [] };

export interface FeedQuery {
	/** Only posts by this user (profile timeline). */
	authorId?: string;
	/** What the reader filters by (#1707); a profile timeline ignores it. */
	choice?: FeedChoice;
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
		showsHomePins(q) ? listHomePins(viewer, q.choice) : Promise.resolve([]),
	]);
	return { ...page, pinned };
}

interface PageOfRows {
	/** When the oldest row read was made; undefined: there was none. */
	from: Date | undefined;
	/** Whose guestbooks the rows read are written in. */
	guestbooks: ObjectIdT[];
	nextCursor: string | null;
	rows: ShownRow[];
}

/**
 * One page of rows as posts. A page of nothing but reposts the reader can't
 * see the posts of reads on, so the feed does not end there.
 */
async function readRows(
	{ filter, options, originals }: FeedFilter,
	{ cursor, limit }: Pick<FeedQuery, "cursor" | "limit">
): Promise<PageOfRows> {
	const read: PageOfRows = {
		from: undefined,
		guestbooks: [],
		nextCursor: cursor ?? null,
		rows: [],
	};
	for (let pages = 0; pages < EMPTY_PAGES_MAX; pages += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: keyset pages, one after the other
		const docs = await PostModel.find(
			{ ...filter, ...cursorFilter(read.nextCursor, "createdAt", -1) },
			POST_FIELDS,
			options
		)
			.sort("-createdAt -_id")
			.limit(limit + 1)
			.lean<PostLean[]>();
		read.guestbooks.push(...docs.flatMap((doc) => doc.guestbookOfId ?? []));
		const page = cursorPage(docs, limit, (d) => ({
			id: d._id,
			v: d.createdAt,
		}));
		read.from = page.items.at(-1)?.createdAt ?? read.from;
		read.nextCursor = page.nextCursor;
		read.rows = await resolveReposts(page.items, originals);
		if (read.rows.length > 0 || !read.nextCursor) {
			break;
		}
	}
	return read;
}

/**
 * The rows of a page. A profile timeline leaves out what the player wrote in
 * guestbooks the viewer may not read, and finding those takes all their posts.
 * So the page is read with every guestbook first: when it holds none that is
 * closed to the viewer, leaving them out would give the same page.
 */
async function pageRows(
	q: FeedQuery,
	viewer: Viewer | null
): Promise<PageOfRows> {
	if (q.authorId) {
		const all = await feedFilter({ ...q, closed: [] }, viewer);
		const read = await readRows(all, q);
		const closed = await closedGuestbooks(read.guestbooks, viewer);
		if (closed.length === 0) {
			return read;
		}
	}
	return readRows(await feedFilter(q, viewer), q);
}

/** Whether the feed has the row (a repost: when it was reposted) after `time`. */
const isNewer = (row: ShownRow | undefined, time: Date): boolean =>
	row !== undefined && (row.repost ?? row.post).createdAt > time;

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
		return listRankedFeed(
			{ choice: q.choice, cursor: q.cursor, limit: q.limit, scope },
			viewer
		);
	}
	const read = await pageRows(q, viewer);
	// load_posts.php: interleave forum threads created in this page's time window
	// (main feed only). The client merges both lists by date. A later page starts
	// where the one before ended, or a thread made between the two is on neither.
	// After the last post come all older threads. A filter can leave few posts or
	// none, with many threads between them: the page then ends at the first
	// thread it has no room for, and the next one starts with that thread.
	const oldest = read.nextCursor ? read.from : undefined;
	const before = decodeCursor(q.cursor)?.value;
	const newest = before instanceof Date ? before : null;
	const { from, off } = q.choice ?? NO_FILTER;
	const withThreads =
		!q.authorId &&
		(q.scope ?? "all") === "all" &&
		from === "everyone" &&
		!off.includes("thread_new");
	const [items, { cut, threads }] = await Promise.all([
		serializeRows(read.rows, viewer),
		withThreads ? threadsInWindow(oldest, newest, viewer) : NO_THREADS,
	]);
	if (!cut) {
		return { items, nextCursor: read.nextCursor, threads };
	}
	return {
		items: items.filter((_, i) => isNewer(read.rows[i], cut)),
		nextCursor: cursorAt(cut),
		threads,
	};
}

/**
 * Polling (`?after=<postId>`): posts created after the given post, or after
 * the repost a post shows for (`repost.id`), newest first (max 50; with a
 * `nextCursor` there are more of them, so the reader loads the feed again).
 * Replaces get_latest_postid + load_new_posts. Nothing for a ranked scope: a
 * new post has no place in it until it is opened again.
 */
export async function listFeedAfter(
	afterId: string,
	q: Pick<FeedQuery, "authorId" | "choice" | "scope">,
	viewer: Viewer | null
): Promise<Omit<FeedPageResult, "threads">> {
	const ranked = isRanked(q.scope) && !q.authorId;
	if (ranked || !ObjectId.isValid(afterId)) {
		return { items: [], nextCursor: null };
	}
	// Only its date is read, so any post the reader has may be the anchor. A
	// repost that was taken back since still has its row.
	const anchor = await PostModel.findById(afterId, "createdAt", {
		...WITH_GUILD_ONLY,
		...WITH_GUESTBOOK,
		...WITH_REPOSTS,
	}).lean();
	if (!anchor) {
		return { items: [], nextCursor: null };
	}
	const { filter, options, originals } = await feedFilter(q, viewer);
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
		.limit(AFTER_MAX + 1)
		.lean<PostLean[]>();
	const page = cursorPage(docs, AFTER_MAX, (d) => ({
		id: d._id,
		v: d.createdAt,
	}));
	const rows = await resolveReposts(page.items, originals);
	return {
		items: await serializeRows(rows, viewer),
		nextCursor: page.nextCursor,
	};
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
