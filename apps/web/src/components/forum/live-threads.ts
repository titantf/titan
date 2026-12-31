import type { ThreadListItem } from "./types";

/**
 * The feed with the threads that came in live on top, until the feed itself is
 * read again: from then on its own copy counts, with today's replies, title,
 * lock and place.
 */
export function withLiveThreads(
	fresh: readonly ThreadListItem[],
	loaded: readonly ThreadListItem[]
): ThreadListItem[] {
	const known = new Set(loaded.map((thread) => thread.id));
	return [...fresh.filter((thread) => !known.has(thread.id)), ...loaded];
}

/**
 * The thread the live poll asks for newer ones than. An empty feed starts
 * before every thread, or its first one would not show.
 */
export const liveStart = (loaded: readonly ThreadListItem[]): string =>
	loaded.reduce((max, { id }) => (id > max ? id : max), "0".repeat(24));

/**
 * The threads of a live poll that belong above what is loaded. Recent Activity
 * is not in the order threads were made: one that is newer than all loaded
 * threads can still be quieter, and comes with a next page (`hasMore`, #6143).
 */
export function liveArrivals(
	incoming: readonly ThreadListItem[],
	loaded: readonly ThreadListItem[],
	{ feed, hasMore }: { feed: "new" | "recent"; hasMore: boolean }
): ThreadListItem[] {
	const time = feed === "recent" ? "lastActivityAt" : "createdAt";
	const last = hasMore ? loaded.at(-1) : undefined;
	const known = new Set(loaded.map((thread) => thread.id));
	return incoming.filter(
		(thread) => !known.has(thread.id) && (!last || thread[time] >= last[time])
	);
}
