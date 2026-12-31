// Thread feeds (legacy load_threads.php, load_new_threads.php,
// load_pinned_threads.php, get_latest_threadid.php and rss_forum.php). The
// related-threads box of forum.php lives in related.ts.
//
// Feeds use keyset (cursor) pagination over (sortField, _id), so "Load More"
// stays stable while new threads arrive and never walks a deep `skip`.
//
// Threads by players the viewer blocked (#216, #1313) are left out in the
// queries, so pages stay full. The staff lists (staff-lists.ts) show everyone.
import {
	FEED_PAGE_SIZE,
	type ForumSearchSort,
	type NewThreadsResponse,
	type ThreadFeed,
	type ThreadFeedPage,
} from "@hype/contracts/forum";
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

import { blockedIdsOf, notByBlocked } from "../social/block-checks";
import { ARCHIVED, NOT_ARCHIVED } from "./archive";
import { ForumError } from "./errors";
import { Types } from "./mongo";
import { withNewReplies } from "./read-state";
import { searchForum } from "./search";
import {
	type CategoryDoc,
	findCategory,
	isObjectIdString,
	type ThreadDoc,
	type ThreadListItem,
	toListItems,
	type Viewer,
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
	archive: "lastActivityAt",
	recent: "lastActivityAt",
	search: "viewCount",
	solved: "lastActivityAt",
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
	/** Search feed: posts on or after this time. */
	from?: Date;
	limit?: number;
	q?: string;
	/** Search feed order (default relevance). */
	sort?: ForumSearchSort;
	/** Search feed: posts before this time. */
	to?: Date;
	viewer?: Viewer | null;
}

async function feedFilter(
	feed: Exclude<ThreadFeed, "search">,
	category: CategoryDoc | null,
	viewer: Viewer | null | undefined
): Promise<Record<string, unknown>> {
	const filter: Record<string, unknown> = {
		deleted: FORUM_DELETED.none,
		...(await notBlockedBy(viewer)),
	};
	if (category) {
		filter.tagIds = category._id;
	}
	if (feed === "new") {
		filter.pinned = false;
	}
	// Archived threads (#451) leave the main feeds; the Archive tab lists only
	// them. Search (search.ts), a player's subscriptions and the Solved tab
	// (#1238) still include them.
	if (feed === "archive") {
		Object.assign(filter, ARCHIVED);
	} else if (feed === "solved") {
		filter.answerId = { $exists: true };
	} else if (feed !== "subscribed") {
		Object.assign(filter, NOT_ARCHIVED);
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
	return filter;
}

/** Leaves out threads by players the viewer blocked. */
const notBlockedBy = async (viewer: Viewer | null | undefined) =>
	notByBlocked("authorId", await blockedIdsOf(viewer?.id));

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
	const categoryLite = category
		? {
				color: category.color ?? "",
				id: String(category._id),
				name: category.name,
			}
		: null;
	if (query.feed === "search") {
		// Threads and replies, with filters and an order (search.ts, #1234).
		const found = await searchForum({
			category,
			cursor: query.cursor,
			from: query.from,
			limit,
			q: query.q,
			sort: query.sort,
			to: query.to,
			viewer: query.viewer,
		});
		return {
			...found,
			category: categoryLite,
			items: await withNewReplies(found.items, query.viewer),
		};
	}
	const field = SORT_FIELD[query.feed];
	const filter = withCursor(
		await feedFilter(query.feed, category, query.viewer),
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
		category: categoryLite,
		items: await withNewReplies(await toListItems(page.items), query.viewer),
		nextCursor: page.nextCursor,
	};
}

/** Live-feed polling (legacy load_new_threads.php): threads created after `after`. */
export async function newThreadsAfter(query: {
	after?: string;
	category?: string;
	feed: "new" | "recent";
	viewer?: Viewer | null;
}): Promise<NewThreadsResponse> {
	const category = query.category ? await findCategory(query.category) : null;
	const filter: Record<string, unknown> = {
		deleted: FORUM_DELETED.none,
		...(await notBlockedBy(query.viewer)),
	};
	if (category) {
		filter.tagIds = category._id;
	}
	if (query.feed === "new") {
		filter.pinned = false;
	}
	Object.assign(filter, NOT_ARCHIVED);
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
export async function latestThreadId(
	viewer: Viewer | null = null
): Promise<string | null> {
	const doc = await ForumThreadModel.findOne({
		deleted: FORUM_DELETED.none,
		...(await notBlockedBy(viewer)),
	})
		.sort({ _id: -1 })
		.select({ _id: 1 })
		.lean();
	return doc ? String(doc._id) : null;
}

/** Legacy rss_forum.php: newest non-deleted threads by creation. */
export async function latestThreads(limit = 5): Promise<ThreadListItem[]> {
	const docs = await ForumThreadModel.find({
		...NOT_ARCHIVED,
		deleted: FORUM_DELETED.none,
	})
		.sort({ _id: -1 })
		.limit(limit)
		.lean<ThreadDoc[]>();
	return toListItems(docs);
}

/** Legacy load_pinned_threads.php: pinned (in one category), ordered by views. */
export async function pinnedThreads(
	viewer: Viewer | null = null,
	categoryParam?: string
): Promise<ThreadListItem[]> {
	const category = categoryParam ? await findCategory(categoryParam) : null;
	const docs = await ForumThreadModel.find({
		...NOT_ARCHIVED,
		...(await notBlockedBy(viewer)),
		deleted: FORUM_DELETED.none,
		pinned: true,
		...(category ? { tagIds: category._id } : {}),
	})
		.sort(sortOf("viewCount"))
		.limit(50)
		.lean<ThreadDoc[]>();
	return withNewReplies(await toListItems(docs), viewer);
}
