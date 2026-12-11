// Activity feed listing (load_posts / load_new_posts / load_user_posts /
// get_latest_postid).
import type { FeedScope } from "@hype/contracts/news";
import { DELETED, mongoose, PostModel } from "@hype/db";
import { cursorFilter, cursorPage } from "@hype/db/lib/pagination";
import { hiddenPostKinds } from "../core/flag-hidden";
import { followingFeedAuthors } from "./follow-lists";
import { loadNewsPrefs, newsFeedFilter } from "./news/prefs";
import { displayablePostFilter } from "./post-visibility";
import type { FeedPost, PostLean } from "./posts";
import { POST_FIELDS, serializePosts } from "./posts";
import type { ThreadCard } from "./profile-extras";
import { threadsInWindow } from "./profile-extras";
import type { Viewer } from "./viewer";

const { ObjectId } = mongoose.Types;

export interface FeedQuery {
	/** Only posts by this user (profile timeline). */
	authorId?: string;
	cursor?: string;
	limit: number;
	/**
	 * "all" (default), "users" (user posts only, legacy load_posts / rss),
	 * "news" (news bot posts only) or "following" (posts by the viewer and the
	 * players they follow, like X; nothing when signed out).
	 */
	scope?: FeedScope;
}

/** A filter no post matches (the Following feed of a signed-out viewer). */
const NOTHING = { _id: { $exists: false } };

/** Visible posts of the scope, minus what the viewer hid (news choices). */
async function feedFilter(
	q: Pick<FeedQuery, "authorId" | "scope">,
	viewer: Viewer | null
): Promise<Record<string, unknown>> {
	const following = q.scope === "following";
	if (following && !viewer) {
		return NOTHING;
	}
	const [prefs, authors, hidden] = await Promise.all([
		loadNewsPrefs(viewer?.id ?? null),
		// A profile timeline (`authorId`) is one author whatever the scope.
		following && viewer && !q.authorId ? followingFeedAuthors(viewer) : null,
		hiddenPostKinds(),
	]);
	return {
		deleted: DELETED.visible,
		...displayablePostFilter(hidden),
		...newsFeedFilter(q.scope ?? "all", prefs),
		...(authors ? { authorId: { $in: authors } } : {}),
		...(q.authorId ? { authorId: new ObjectId(q.authorId) } : {}),
	};
}

/** Newest-first page with an opaque (createdAt, _id) cursor. */
export async function listFeed(
	q: FeedQuery,
	viewer: Viewer | null
): Promise<{
	items: FeedPost[];
	nextCursor: string | null;
	threads: ThreadCard[];
}> {
	const docs = await PostModel.find({
		...(await feedFilter(q, viewer)),
		...cursorFilter(q.cursor, "createdAt", -1),
	})
		.sort("-createdAt -_id")
		.limit(q.limit + 1)
		.select(POST_FIELDS)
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
		serializePosts(page.items, viewer),
		withThreads ? threadsInWindow(oldest, newest) : Promise.resolve([]),
	]);
	return { items, nextCursor: page.nextCursor, threads };
}

/**
 * Polling (`?after=<postId>`): posts created after the given post, newest
 * first (max 50). Replaces get_latest_postid + load_new_posts.
 */
export async function listFeedAfter(
	afterId: string,
	q: Pick<FeedQuery, "authorId" | "scope">,
	viewer: Viewer | null
): Promise<FeedPost[]> {
	if (!ObjectId.isValid(afterId)) {
		return [];
	}
	const anchor = await PostModel.findById(afterId).select("createdAt").lean();
	if (!anchor) {
		return [];
	}
	const docs = await PostModel.find({
		...(await feedFilter(q, viewer)),
		$or: [
			{ createdAt: { $gt: anchor.createdAt } },
			{ _id: { $gt: anchor._id }, createdAt: anchor.createdAt },
		],
	})
		.sort("-createdAt -_id")
		.limit(50)
		.select(POST_FIELDS)
		.lean<PostLean[]>();
	return serializePosts(docs, viewer);
}

/** get_latest_postid.php equivalent. */
export async function latestPostId(): Promise<string | null> {
	const doc = await PostModel.findOne({
		deleted: DELETED.visible,
		...displayablePostFilter(await hiddenPostKinds()),
	})
		.sort("-createdAt -_id")
		.select("_id")
		.lean();
	return doc ? String(doc._id) : null;
}
