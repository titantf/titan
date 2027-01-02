// The rows of the feed in their order (#6991): posts and forum threads, where
// the reader had seen everything, and what is not loaded yet. No React.

import { shownAt } from "./feed-posts";
import { groupNewsRuns } from "./news/news-logic";
import type { FeedPost, ThreadCard } from "./types";

export type Entry =
	| { kind: "post"; at: string; post: FeedPost }
	| { kind: "thread"; at: string; thread: ThreadCard }
	/** "seen": all below it is old. "gap": posts are missing here. */
	| { kind: "mark"; at: string; mark: "gap" | "seen" };

/** New rows that make the button worth showing. */
export const NEW_MIN = 5;

export const isNewsEntry = (entry: Entry): boolean =>
	entry.kind === "post" && Boolean(entry.post.news);

/** The forum threads that came with these pages. */
export const threadsOf = (
	data: { pages: { threads?: ThreadCard[] }[] } | undefined
): ThreadCard[] => data?.pages.flatMap((page) => page.threads ?? []) ?? [];

const postEntry = (post: FeedPost): Entry => ({
	at: shownAt(post),
	kind: "post",
	post,
});

/**
 * Posts + interleaved forum threads, newest first (legacy load_posts.php).
 * A ranked feed has no threads and keeps the server's order.
 */
export function mergeEntries(
	posts: FeedPost[],
	threads: ThreadCard[],
	ranked: boolean
): Entry[] {
	const seen = new Set<string>();
	const list = posts.map(postEntry);
	if (ranked) {
		return list;
	}
	for (const thread of threads) {
		if (!seen.has(thread.id)) {
			seen.add(thread.id);
			list.push({ at: thread.createdAt, kind: "thread", thread });
		}
	}
	return list.sort((a, b) => b.at.localeCompare(a.at));
}

/** What the reader wrote, did or reposted is not new to them. */
export function isOwn(entry: Entry, viewerId: string | undefined): boolean {
	if (!viewerId || entry.kind === "mark") {
		return false;
	}
	const by =
		entry.kind === "thread"
			? entry.thread.author
			: (entry.post.repost?.by ?? entry.post.author);
	return by?.id === viewerId;
}

/** The list with a gap in it: posts are missing above `below`. */
export const withGap = (above: Entry[], below: Entry[], at: string): Entry[] =>
	above.length > 0
		? [...above, { at, kind: "mark", mark: "gap" }, ...below]
		: below;

/**
 * The list with a line between what is new and what the reader had seen. None
 * when nothing above it is new to them, or when posts are missing there.
 */
export function withSeen(
	entries: Entry[],
	seen: string | undefined,
	viewerId: string | undefined
): Entry[] {
	const first = seen
		? entries.findIndex(({ at, kind }) => kind !== "mark" && at <= seen)
		: -1;
	const above = entries.slice(0, Math.max(first, 0));
	if (
		!(seen && above.some((entry) => !isOwn(entry, viewerId))) ||
		above.at(-1)?.kind === "mark"
	) {
		return entries;
	}
	return [
		...above,
		{ at: seen, kind: "mark", mark: "seen" },
		...entries.slice(first),
	];
}

/**
 * Whether enough came in since `seen` to lead the reader back: a folded run of
 * news is one row, and where everything loaded is new, `more` of it may follow.
 */
export function hasEnoughNew(
	entries: Entry[],
	{
		more,
		pending,
		seen,
		viewerId,
	}: {
		more: boolean;
		pending: FeedPost[];
		seen: string;
		viewerId: string | undefined;
	}
): boolean {
	const fresh = entries.filter(({ at }) => at > seen);
	if (more && fresh.length > 0 && fresh.length === entries.length) {
		return true;
	}
	const rows = groupNewsRuns(
		[...pending.map(postEntry), ...fresh],
		isNewsEntry
	).filter((row) => row.kind === "group" || !isOwn(row.entry, viewerId));
	return rows.length >= NEW_MIN;
}
