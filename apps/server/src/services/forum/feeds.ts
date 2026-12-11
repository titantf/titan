// Thread feeds (legacy load_threads.php, load_new_threads.php,
// load_pinned_threads.php, get_latest_threadid.php, rss_forum.php and the
// related-threads box of forum.php).
//
// Feeds use keyset (cursor) pagination over (sortField, _id), so "Load More"
// stays stable while new threads arrive and never walks a deep `skip`.
import type {
	NewThreadsResponse,
	RelatedThreads,
	ThreadFeed,
	ThreadFeedPage,
} from "@hype/contracts/forum";
import { FEED_PAGE_SIZE, SEARCH_MIN_LENGTH } from "@hype/contracts/forum";
import {
	FORUM_DELETED,
	ForumSubscriptionModel,
	ForumThreadModel,
} from "@hype/db";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
} from "@hype/db/lib/pagination";
import { z } from "zod";

import { phraseSearch } from "../core/text-search";
import { ForumError } from "./errors";
import { Types } from "./mongo";
import type { CategoryDoc, ThreadDoc, ThreadListItem, Viewer } from "./shared";
import {
	findCategory,
	findThread,
	isObjectIdString,
	toListItems,
} from "./shared";

export {
	FEED_PAGE_SIZE,
	SEARCH_MIN_LENGTH,
	THREAD_FEEDS,
	type ThreadFeed,
} from "@hype/contracts/forum";

/** Feed page size bounds (legacy 15 per page). */
export const FEED_MAX_LIMIT = 50;

/** `?cursor=&limit=` for feeds (default 15, at most 50). */
export const feedCursorSchema = cursorQuerySchema.extend({
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(FEED_MAX_LIMIT)
		.default(FEED_PAGE_SIZE),
});

type SortField = "createdAt" | "lastActivityAt" | "score" | "viewCount";

/** Sort key per feed; every feed sorts `{ [field]: -1, _id: -1 }`. */
const SORT_FIELD: Record<ThreadFeed, SortField> = {
	new: "createdAt",
	recent: "lastActivityAt",
	search: "viewCount",
	subscribed: "viewCount",
	top: "viewCount",
	trending: "score",
};

const sortOf = (field: SortField) => ({
	[field]: -1 as const,
	_id: -1 as const,
});

export interface FeedQuery {
	category?: string;
	cursor?: string;
	feed: ThreadFeed;
	limit?: number;
	q?: string;
	viewer?: Viewer | null;
}

async function feedFilter(
	feed: ThreadFeed,
	category: CategoryDoc | null,
	q: string | undefined,
	viewer: Viewer | null | undefined
): Promise<Record<string, unknown>> {
	const filter: Record<string, unknown> = { deleted: FORUM_DELETED.none };
	if (category) {
		filter.tagIds = category._id;
	}
	if (feed === "new") {
		filter.pinned = false;
	}
	if (feed === "subscribed") {
		if (!viewer) {
			throw new ForumError(
				401,
				"UNAUTHORIZED",
				"You must be logged in to do this."
			);
		}
		const subs = await ForumSubscriptionModel.find({
			userId: new Types.ObjectId(viewer.id),
		})
			.select({ threadId: 1 })
			.limit(5000)
			.lean();
		filter._id = { $in: subs.map((s) => s.threadId) };
	}
	if (feed === "search") {
		const term = (q ?? "").trim();
		if (term.length < SEARCH_MIN_LENGTH) {
			throw new ForumError(
				400,
				"SEARCH_TOO_SHORT",
				`Type ${SEARCH_MIN_LENGTH} or more characters to search.`
			);
		}
		// Phrase match on the forum_thread_search text index (legacy LIKE
		// '%term%' became an unanchored regex that scanned every thread).
		filter.$text = phraseSearch(term.slice(0, 100));
	}
	return filter;
}

/** Combine the feed filter with the cursor filter (both may use `$or`). */
const withCursor = (
	filter: Record<string, unknown>,
	cursor: Record<string, unknown>
): Record<string, unknown> =>
	Object.keys(cursor).length === 0 ? filter : { $and: [filter, cursor] };

const sortValue = (doc: ThreadDoc, field: SortField): Date | number => {
	const value = doc[field];
	if (value instanceof Date || typeof value === "number") {
		return value;
	}
	return field === "lastActivityAt" ? doc.createdAt : 0;
};

export async function listThreads(query: FeedQuery): Promise<ThreadFeedPage> {
	const limit = Math.min(
		Math.max(query.limit ?? FEED_PAGE_SIZE, 1),
		FEED_MAX_LIMIT
	);
	const category = query.category ? await findCategory(query.category) : null;
	const field = SORT_FIELD[query.feed];
	const filter = withCursor(
		await feedFilter(query.feed, category, query.q, query.viewer),
		cursorFilter(query.cursor, field, -1)
	);
	const docs = await ForumThreadModel.find(filter)
		.sort(sortOf(field))
		.limit(limit + 1)
		.lean<ThreadDoc[]>();
	const page = cursorPage(docs, limit, (d) => ({
		id: d._id,
		v: sortValue(d, field),
	}));
	return {
		category: category
			? {
					color: category.color ?? "",
					id: String(category._id),
					name: category.name,
				}
			: null,
		items: await toListItems(page.items),
		nextCursor: page.nextCursor,
	};
}

/** Live-feed polling (legacy load_new_threads.php): threads created after `after`. */
export async function newThreadsAfter(query: {
	after?: string;
	category?: string;
	feed: "new" | "recent";
}): Promise<NewThreadsResponse> {
	const category = query.category ? await findCategory(query.category) : null;
	const filter: Record<string, unknown> = { deleted: FORUM_DELETED.none };
	if (category) {
		filter.tagIds = category._id;
	}
	if (query.feed === "new") {
		filter.pinned = false;
	}
	if (query.after && isObjectIdString(query.after)) {
		filter._id = { $gt: new Types.ObjectId(query.after) };
	}
	const docs = await ForumThreadModel.find(filter)
		.sort({ _id: -1 })
		.limit(query.after ? 50 : 1)
		.lean<ThreadDoc[]>();
	return {
		items: query.after ? await toListItems(docs) : [],
		latestId: docs[0] ? String(docs[0]._id) : (query.after ?? null),
	};
}

/** Legacy get_latest_threadid.php. */
export async function latestThreadId(): Promise<string | null> {
	const doc = await ForumThreadModel.findOne({ deleted: FORUM_DELETED.none })
		.sort({ _id: -1 })
		.select({ _id: 1 })
		.lean();
	return doc ? String(doc._id) : null;
}

/** Legacy rss_forum.php: newest non-deleted threads by creation. */
export async function latestThreads(limit = 5): Promise<ThreadListItem[]> {
	const docs = await ForumThreadModel.find({ deleted: FORUM_DELETED.none })
		.sort({ _id: -1 })
		.limit(limit)
		.lean<ThreadDoc[]>();
	return toListItems(docs);
}

/** Legacy load_pinned_threads.php: pinned, ordered by views. */
export async function pinnedThreads(): Promise<ThreadListItem[]> {
	const docs = await ForumThreadModel.find({
		deleted: FORUM_DELETED.none,
		pinned: true,
	})
		.sort(sortOf("viewCount"))
		.limit(50)
		.lean<ThreadDoc[]>();
	return toListItems(docs);
}

/** "Similar from <tag>" (newest in the primary tag) or "Trending Discussions". */
export async function relatedThreads(param: string): Promise<RelatedThreads> {
	const thread = await findThread(param);
	const exclude = { _id: { $ne: thread._id }, deleted: FORUM_DELETED.none };
	const tags = (await toListItems([thread]))[0]?.tags ?? [];
	const primary = tags[0] ?? null;
	if (primary) {
		const docs = await ForumThreadModel.find({
			...exclude,
			pinned: false,
			tagIds: new Types.ObjectId(primary.id),
		})
			.sort(sortOf("createdAt"))
			.limit(FEED_PAGE_SIZE)
			.lean<ThreadDoc[]>();
		if (docs.length > 0) {
			return { items: await toListItems(docs), kind: "tag", tag: primary };
		}
	}
	const docs = await ForumThreadModel.find(exclude)
		.sort(sortOf("score"))
		.limit(FEED_PAGE_SIZE)
		.lean<ThreadDoc[]>();
	return { items: await toListItems(docs), kind: "trending", tag: null };
}
