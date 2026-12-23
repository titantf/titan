// Related threads beside a thread page (legacy forum.php side box).
//
// Picked by category and topic: threads that share a category with the
// current one, and threads whose titles share words with its title (the
// forum_thread_search text index). Each candidate is ranked by shared
// categories, shared title words, text score and recency. Never the current
// thread, deleted, archived or pinned threads, or one by a player the viewer
// blocked. With no match at all it falls back to the trending feed.
import type { RelatedThreads } from "@hype/contracts/forum";
import { FORUM_DELETED, ForumThreadModel } from "@hype/db";

import { SEARCH_MAX_TIME_MS } from "../core/text-search";
import { blockedIdsOf, notByBlocked } from "../social/block-checks";
import { findThread, type ThreadDoc, toListItems, type Viewer } from "./shared";

/** Most threads the sidebar shows. */
export const RELATED_LIMIT = 6;

/** How many threads each source (category, topic) reads before ranking. */
const CANDIDATES = 40;
/** Title words used for the topic match. */
const MAX_TERMS = 8;
const WORD_RE = /[\p{L}\p{N}]+/gu;

/** Words too common to say two titles share a topic. */
const STOP_WORDS = new Set(
	(
		"about after again all also and any are because been before but can " +
		"cant could did does dont for from get got had has have help how its " +
		"just like make more most new not now off one only our out please " +
		"really should some still than that the their them then there these " +
		"they this thread too two use very was way what when where which who " +
		"why will with would you your"
	).split(" ")
);

/** Distinct lowercase title words worth matching on (3+ letters, no stop words). */
export function titleTerms(title: string): string[] {
	const words = (title.toLowerCase().replace(/['’]/g, "").match(WORD_RE) ??
		[]) as string[];
	const terms = new Set<string>();
	for (const word of words) {
		if (word.length >= 3 && !STOP_WORDS.has(word)) {
			terms.add(word);
		}
		if (terms.size >= MAX_TERMS) {
			break;
		}
	}
	return [...terms];
}

type Candidate = ThreadDoc & { textScore?: number };

const DAY_MS = 86_400_000;

/**
 * Rank of one candidate: shared categories weigh most (the first category of
 * the thread counts double), then shared title words, the text score, and a
 * small bonus for recent activity. `null` when it is not related enough.
 */
export function relatedScore(
	current: { tagIds: string[]; terms: string[] },
	candidate: {
		lastActivityAt: Date;
		tagIds: string[];
		terms: string[];
		textScore?: number;
	},
	now = Date.now()
): number | null {
	const tags = new Set(candidate.tagIds);
	const sharedTags = current.tagIds.filter((id) => tags.has(id)).length;
	const [first] = current.tagIds;
	const primary = first && tags.has(first) ? 1 : 0;
	const words = new Set(candidate.terms);
	const sharedTerms = current.terms.filter((t) => words.has(t)).length;
	// Topic-only picks (another category) need a real title overlap: two
	// shared words, or one when the title has only one or two to give.
	const minTerms = current.terms.length <= 2 ? 1 : 2;
	if (sharedTags === 0 && sharedTerms < minTerms) {
		return null;
	}
	const ageDays =
		Math.max(0, now - candidate.lastActivityAt.getTime()) / DAY_MS;
	return (
		sharedTags * 3 +
		primary * 3 +
		sharedTerms * 2 +
		Math.min(candidate.textScore ?? 0, 4) * 0.5 +
		1 / (1 + ageDays / 30)
	);
}

const ids = (doc: { tagIds?: unknown[] | null }) =>
	(doc.tagIds ?? []).map(String);

/** `GET /threads/:id/related`: up to RELATED_LIMIT threads by category and topic. */
export async function relatedThreads(
	param: string,
	viewer: Viewer | null = null
): Promise<RelatedThreads> {
	const [thread, blocked] = await Promise.all([
		findThread(param),
		blockedIdsOf(viewer?.id),
	]);
	const visible: Record<string, unknown> = {
		_id: { $ne: thread._id },
		archivedAt: { $exists: false },
		deleted: FORUM_DELETED.none,
		pinned: false,
		...notByBlocked("authorId", blocked),
	};
	const current = { tagIds: ids(thread), terms: titleTerms(thread.title) };
	const [byCategory, byTopic] = await Promise.all([
		current.tagIds.length > 0
			? ForumThreadModel.find({ ...visible, tagIds: { $in: thread.tagIds } })
					.sort({ createdAt: -1, _id: -1 })
					.limit(CANDIDATES)
					.lean<Candidate[]>()
			: Promise.resolve([] as Candidate[]),
		current.terms.length > 0
			? ForumThreadModel.find(
					{ ...visible, $text: { $search: current.terms.join(" ") } },
					{ textScore: { $meta: "textScore" } }
				)
					.sort({ textScore: { $meta: "textScore" } })
					.limit(CANDIDATES)
					.maxTimeMS(SEARCH_MAX_TIME_MS)
					.lean<Candidate[]>()
					// A slow or failed text search still leaves the category picks.
					.catch(() => [] as Candidate[])
			: Promise.resolve([] as Candidate[]),
	]);
	const pool = new Map<string, Candidate>();
	for (const doc of [...byTopic, ...byCategory]) {
		const prev = pool.get(String(doc._id));
		pool.set(String(doc._id), {
			...doc,
			textScore: prev?.textScore ?? doc.textScore,
		});
	}
	const now = Date.now();
	const ranked = [...pool.values()]
		.map((doc) => {
			const lastActivityAt = new Date(doc.lastActivityAt ?? doc.createdAt);
			const score = relatedScore(
				current,
				{
					lastActivityAt,
					tagIds: ids(doc),
					terms: titleTerms(doc.title),
					textScore: doc.textScore,
				},
				now
			);
			return { doc, lastActivityAt, score };
		})
		.filter((r): r is typeof r & { score: number } => r.score !== null)
		.sort(
			(a, b) =>
				b.score - a.score ||
				b.lastActivityAt.getTime() - a.lastActivityAt.getTime()
		)
		.slice(0, RELATED_LIMIT)
		.map(({ doc }) => {
			const { textScore: _score, ...rest } = doc;
			return rest as ThreadDoc;
		});
	if (ranked.length > 0) {
		// `kind: "tag"` = picked by category and topic; `tag` is the thread's
		// first category when any pick shares it.
		const items = await toListItems(ranked);
		const [primary] = current.tagIds;
		const tag =
			items.flatMap((i) => i.tags).find((t) => t.id === primary) ?? null;
		return { items, kind: "tag", tag };
	}
	const trending = await ForumThreadModel.find(visible)
		.sort({ score: -1, _id: -1 })
		.limit(RELATED_LIMIT)
		.lean<ThreadDoc[]>();
	return { items: await toListItems(trending), kind: "trending", tag: null };
}
