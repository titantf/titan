// Forum search (#1234): the Search feed of /threads. Finds threads by title
// and text (forum_thread_search) and replies by text (forum_comment_search),
// both phrase `$text` matches as in the navbar search (core/text-search.ts),
// narrowed by category and a date range, in order of best match, newest post
// or most replies. Archived threads (#451) stay in the results and their cards
// say so (`archived`).
//
// One row per thread. A thread whose own title or text matched is a thread
// hit; a thread found only through its replies carries the best reply as
// `match`, and its card links to that reply. Each source reads at most
// SEARCH_CANDIDATES documents and the merged list pages by offset.
import {
	FEED_PAGE_SIZE,
	type ForumSearchMatch,
	type ForumSearchSort,
	SEARCH_MIN_LENGTH,
	type ThreadFeedPage,
} from "@hype/contracts/forum";
import {
	FORUM_DELETED,
	type ForumComment,
	ForumCommentModel,
	ForumThreadModel,
} from "@hype/db";
import { InvalidCursorError } from "@hype/db/lib/pagination";

import {
	phraseSearch,
	SEARCH_MAX_TIME_MS,
	withSearchSlot,
} from "../core/text-search";
import { blockedIdsOf, notByBlocked } from "../social/block-checks";
import { authorOf, loadAuthors } from "./authors";
import { isLegacyComment } from "./comment-html";
import { ForumError } from "./errors";
import { buildRenderContext, forumExcerpt } from "./format";
import { type ObjectId, Types } from "./mongo";
import { hiddenParents } from "./read-state";
import {
	type CategoryDoc,
	type ThreadDoc,
	toListItems,
	type Viewer,
} from "./shared";

/** Most threads and most replies each search reads before ranking. */
export const SEARCH_CANDIDATES = 200;
/** One search query's time cap: the navbar's, with room for a full page. */
const SEARCH_TIME_MS = SEARCH_MAX_TIME_MS * 4;
/** Characters of a matched reply shown on the card. */
export const MATCH_EXCERPT_LENGTH = 220;
/** Searched words longer than this are cut (the box allows 100). */
const TERM_MAX = 100;

export interface ForumSearchQuery {
	category?: CategoryDoc | null;
	cursor?: string;
	/** Posts written on or after this time. */
	from?: Date;
	limit?: number;
	q?: string;
	sort?: ForumSearchSort;
	/** Posts written before this time. */
	to?: Date;
	/** Threads and replies by players they blocked are left out (#1313). */
	viewer?: Viewer | null;
}

type ScoredThread = ThreadDoc & { textScore?: number };
type CommentDoc = ForumComment & { _id: ObjectId; textScore?: number };

interface Hit {
	/** Date of the post that matched (the thread's or the reply's). */
	at: number;
	reply: CommentDoc | null;
	score: number;
	thread: ThreadDoc;
}

const CURSOR_RE = /^\d{1,4}$/;

/** Offset of the page: 0 without a cursor, `400 INVALID_CURSOR` for a bad one. */
export function searchOffset(cursor: string | undefined): number {
	if (!cursor) {
		return 0;
	}
	if (!CURSOR_RE.test(cursor)) {
		throw new InvalidCursorError();
	}
	return Number(cursor);
}

function dateRange(from?: Date, to?: Date): Record<string, unknown> {
	const range: Record<string, Date> = {};
	if (from) {
		range.$gte = from;
	}
	if (to) {
		range.$lt = to;
	}
	return Object.keys(range).length > 0 ? { createdAt: range } : {};
}

const SCORE = { textScore: { $meta: "textScore" } } as const;

/** The candidates' order in the database, so the cap keeps the right ones. */
function candidateSort(
	sort: ForumSearchSort,
	kind: "thread" | "reply"
): Record<string, 1 | -1 | { $meta: "textScore" }> {
	if (sort === "relevance") {
		return SCORE;
	}
	if (sort === "replies" && kind === "thread") {
		return { commentCount: -1, createdAt: -1, _id: -1 };
	}
	return { createdAt: -1, _id: -1 };
}

const time = (d: Date | string | number | null | undefined) =>
	d ? new Date(d).getTime() : 0;

/** Rank hits for one order; ties go to the newer post, then the newer thread. */
export function rankHits<
	T extends {
		at: number;
		score: number;
		thread: { _id: unknown; commentCount?: number | null };
	},
>(hits: T[], sort: ForumSearchSort): T[] {
	const comments = (h: T) => h.thread.commentCount ?? 0;
	return [...hits].sort(
		(a, b) =>
			(sort === "relevance" ? b.score - a.score : 0) ||
			(sort === "replies" ? comments(b) - comments(a) : 0) ||
			b.at - a.at ||
			String(b.thread._id).localeCompare(String(a.thread._id))
	);
}

/**
 * Up to `max` characters of `text` around the first place `term` appears, with
 * an ellipsis where it was cut. From the start when the term is not found.
 */
export function excerptAround(text: string, term: string, max: number): string {
	if (text.length <= max) {
		return text;
	}
	const at = text.toLowerCase().indexOf(term.toLowerCase());
	// Some words before the match, so it reads in context.
	let start = at > 0 ? Math.max(0, at - Math.floor(max / 4)) : 0;
	start = Math.min(start, text.length - max);
	if (start > 0) {
		const space = text.indexOf(" ", start);
		if (space !== -1 && space < at) {
			start = space + 1;
		}
	}
	const end = Math.min(text.length, start + max);
	return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

async function toMatches(
	replies: CommentDoc[],
	term: string
): Promise<Map<string, ForumSearchMatch>> {
	if (replies.length === 0) {
		return new Map();
	}
	const [authors, context] = await Promise.all([
		loadAuthors(replies.map((r) => r.authorId)),
		buildRenderContext(
			replies.map((r) => r.message),
			replies.filter(isLegacyComment).map((r) => r.message)
		),
	]);
	return new Map(
		replies.map((r) => [
			String(r._id),
			{
				author: authorOf(authors, r.authorId),
				commentId: String(r._id),
				createdAt: new Date(r.createdAt).toISOString(),
				excerpt: excerptAround(
					forumExcerpt(r.message, 2000, context, {
						legacy: isLegacyComment(r),
					}),
					term,
					MATCH_EXCERPT_LENGTH
				),
			},
		])
	);
}

/**
 * Filter for replies in threads this search may show. It is part of the query,
 * so replies elsewhere cannot use up SEARCH_CANDIDATES (#4475).
 */
async function inShownThreads(
	category: CategoryDoc | null | undefined,
	blocked: ObjectId[]
): Promise<Record<string, unknown>> {
	const idsOf = async (filter: Record<string, unknown>) =>
		(
			await ForumThreadModel.find(filter, { _id: 1 })
				.maxTimeMS(SEARCH_TIME_MS)
				.lean<{ _id: ObjectId }[]>()
		).map((t) => t._id);
	if (category) {
		return {
			threadId: {
				$in: await idsOf({
					deleted: FORUM_DELETED.none,
					tagIds: category._id,
					...notByBlocked("authorId", blocked),
				}),
			},
		};
	}
	const removed = { deleted: { $gt: FORUM_DELETED.none } };
	return {
		threadId: {
			$nin: await idsOf(
				blocked.length > 0
					? { $or: [removed, { authorId: { $in: blocked } }] }
					: removed
			),
		},
	};
}

/** The replies the thread page shows: not those under a hidden comment. */
async function shownReplies(
	replies: CommentDoc[],
	blocked: ObjectId[]
): Promise<CommentDoc[]> {
	const hidden = await hiddenParents(
		replies.flatMap((r) => r.parentId ?? []),
		blocked
	);
	return replies.filter((r) => !(r.parentId && hidden.has(String(r.parentId))));
}

/** One hit per thread: its own match, else its best reply's. */
async function mergeHits(
	threads: ScoredThread[],
	replies: CommentDoc[],
	shown: Record<string, unknown>
): Promise<Hit[]> {
	const byThread = new Map<string, Hit>();
	for (const t of threads) {
		const { textScore, ...thread } = t;
		byThread.set(String(t._id), {
			at: time(t.createdAt),
			reply: null,
			score: textScore ?? 0,
			thread,
		});
	}
	// Threads found only through a reply: still visible, in the category, not
	// by a blocked player.
	const others = [
		...new Set(
			replies.map((r) => String(r.threadId)).filter((id) => !byThread.has(id))
		),
	];
	if (others.length === 0) {
		return [...byThread.values()];
	}
	const parents = await ForumThreadModel.find({
		_id: { $in: others.map((id) => new Types.ObjectId(id)) },
		deleted: FORUM_DELETED.none,
		...shown,
	})
		.maxTimeMS(SEARCH_TIME_MS)
		.lean<ThreadDoc[]>();
	const parentById = new Map(parents.map((t) => [String(t._id), t]));
	// Replies arrive best first in this order: the first per thread wins.
	for (const reply of replies) {
		const id = String(reply.threadId);
		const thread = parentById.get(id);
		if (thread && !byThread.has(id)) {
			byThread.set(id, {
				at: time(reply.createdAt),
				reply,
				score: reply.textScore ?? 0,
				thread,
			});
		}
	}
	return [...byThread.values()];
}

/** `GET /threads?feed=search`: threads and replies matching `q`. */
export async function searchForum(
	query: ForumSearchQuery
): Promise<Omit<ThreadFeedPage, "category">> {
	const term = (query.q ?? "").trim().slice(0, TERM_MAX);
	if (term.length < SEARCH_MIN_LENGTH) {
		throw new ForumError(
			400,
			"SEARCH_TOO_SHORT",
			`Type ${SEARCH_MIN_LENGTH} or more characters to search.`
		);
	}
	const sort = query.sort ?? "relevance";
	const limit = Math.max(1, query.limit ?? FEED_PAGE_SIZE);
	const offset = searchOffset(query.cursor);
	const text = phraseSearch(term);
	const dates = dateRange(query.from, query.to);
	const blocked = await blockedIdsOf(query.viewer?.id);
	const notBlocked = notByBlocked("authorId", blocked);
	const shown = {
		...(query.category ? { tagIds: query.category._id } : {}),
		...notBlocked,
	};

	const hits = await withSearchSlot(async () => {
		const inShown = await inShownThreads(query.category, blocked);
		const [threads, replies] = await Promise.all([
			ForumThreadModel.find(
				{
					$text: text,
					deleted: FORUM_DELETED.none,
					...shown,
					...dates,
				},
				SCORE
			)
				.sort(candidateSort(sort, "thread"))
				.limit(SEARCH_CANDIDATES)
				.maxTimeMS(SEARCH_TIME_MS)
				.lean<ScoredThread[]>(),
			ForumCommentModel.find(
				{
					$text: text,
					deleted: FORUM_DELETED.none,
					...inShown,
					...notBlocked,
					...dates,
				},
				SCORE
			)
				.sort(candidateSort(sort, "reply"))
				.limit(SEARCH_CANDIDATES)
				.maxTimeMS(SEARCH_TIME_MS)
				.lean<CommentDoc[]>(),
		]);
		const merged = await mergeHits(
			threads,
			await shownReplies(replies, blocked),
			shown
		);
		return rankHits(merged, sort);
	});

	const page = hits.slice(offset, offset + limit);
	const [items, matches] = await Promise.all([
		toListItems(page.map((h) => h.thread)),
		toMatches(
			page.flatMap((h) => (h.reply ? [h.reply] : [])),
			term
		),
	]);
	const next = offset + limit;
	return {
		items: items.map((item, i) => {
			const reply = page[i]?.reply;
			return {
				...item,
				match: reply ? (matches.get(String(reply._id)) ?? null) : null,
			};
		}),
		nextCursor: next < hits.length ? String(next) : null,
	};
}
