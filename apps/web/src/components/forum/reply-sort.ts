/*
 * The order of a thread's replies (#1237), kept in the address as `?sort=`
 * (the default left out), and where "Jump to latest" goes. Plain functions
 * (unit-tested).
 */
import { FORUM_REPLY_SORTS, type ForumReplySort } from "@hype/contracts/forum";
import type { FeedComment } from "@/components/social/types";

export const DEFAULT_REPLY_SORT: ForumReplySort = "oldest";

const LABELS: Record<ForumReplySort, string> = {
	newest: "Newest",
	oldest: "Oldest",
	top: "Top",
};

export const REPLY_SORT_OPTIONS = FORUM_REPLY_SORTS.map((value) => ({
	label: LABELS[value],
	value,
}));

/** `sort=` from the address; anything unknown is the default. */
export const parseReplySort = (
	value: string | string[] | undefined
): ForumReplySort =>
	FORUM_REPLY_SORTS.find((sort) => sort === value) ?? DEFAULT_REPLY_SORT;

/** From this many replies on, the newest one is worth a button. */
export const LONG_THREAD = 20;

/** The reply "Jump to latest" goes to; null: no button. */
export function latestToJump(
	latestId: string | null | undefined,
	items: readonly { id: string }[],
	hasMore: boolean
): string | null {
	const long = hasMore || items.length >= LONG_THREAD;
	return long && latestId && items[0]?.id !== latestId ? latestId : null;
}

/** Each reply once: likes move replies from page to page in the Top order. */
export const uniqueById = <T extends { id: string }>(
	items: readonly T[]
): T[] => [...new Map(items.map((item) => [item.id, item])).values()];

/** The viewer's new replies without a deleted one and what was under it. */
export const withoutReply = (
	posted: readonly FeedComment[],
	id: string
): FeedComment[] => posted.filter((c) => c.id !== id && c.replyTo !== id);

/**
 * The loaded replies and the viewer's new ones (`posted`, oldest first) that
 * are not in them: at the end, or with the newest first a new top-level reply
 * at the top.
 */
export function addPosted(
	loaded: readonly FeedComment[],
	posted: readonly FeedComment[],
	newestFirst: boolean
): FeedComment[] {
	const ids = new Set(loaded.map((c) => c.id));
	const added = posted.filter((c) => !ids.has(c.id));
	if (!newestFirst) {
		return [...loaded, ...added];
	}
	return [
		...added.filter((c) => !c.replyTo).reverse(),
		...loaded,
		...added.filter((c) => c.replyTo),
	];
}
