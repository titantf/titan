// Unread lines of a chat channel and the order of lines that arrive late:
// where the "New messages" divider sits, how a catch-up read merges into the
// timeline and where it starts. Pure helpers (unread.test.ts); the state
// lives in use-unread.ts and use-channel-feed.ts.
import type { ChatMessage } from "@hype/contracts/chat";

import { byTime, type Entry } from "@/components/chat/message-groups";

/** The divider's place in the timeline (one per channel). */
export const UNREAD_DIVIDER_ID = "marker:unread";

/**
 * Where the "New messages" divider sits: above message `id`, or, once that
 * message was removed, above the next message from someone else.
 */
export interface UnreadAnchor {
	at: string;
	id: string;
}

export const anchorOf = (msg: ChatMessage): UnreadAnchor => ({
	at: msg.createdAt,
	id: msg.id,
});

/** Messages from someone else among `entries`, in their order. */
export const fromOthers = (entries: readonly Entry[]): ChatMessage[] =>
	entries.flatMap((e) => (e.kind === "msg" && !e.msg.mine ? [e.msg] : []));

/** Messages from someone else written after `mark` (ISO time). */
export const unreadSince = (
	entries: readonly Entry[],
	mark: string
): ChatMessage[] => fromOthers(entries).filter((m) => m.createdAt > mark);

/** The newest message time among `entries` and `current` (ISO, or null). */
export function newestAt(
	entries: readonly Entry[],
	current: string | null
): string | null {
	let newest = current;
	for (const e of entries) {
		if (e.kind === "msg" && (newest === null || e.msg.createdAt > newest)) {
			newest = e.msg.createdAt;
		}
	}
	return newest;
}

/** The timeline with the divider above the anchor; unchanged without one. */
export function withDivider(
	entries: Entry[],
	anchor: UnreadAnchor | null
): Entry[] {
	if (!anchor) {
		return entries;
	}
	let index = entries.findIndex((e) => e.id === anchor.id);
	if (index < 0) {
		index = entries.findIndex(
			(e) => e.kind === "msg" && !e.msg.mine && e.msg.createdAt >= anchor.at
		);
	}
	if (index < 0) {
		return entries;
	}
	return [
		...entries.slice(0, index),
		{ id: UNREAD_DIVIDER_ID, kind: "marker" },
		...entries.slice(index),
	];
}

/** When a line happened, in ms (NaN for a divider). */
function lineTime(entry: Entry | undefined): number {
	switch (entry?.kind) {
		case "msg":
			return Date.parse(entry.msg.createdAt);
		case "event":
			return Date.parse(entry.ev.at);
		case "map":
			return Date.parse(entry.change.at);
		default:
			return Number.NaN;
	}
}

/**
 * Add `fresh` lines in time order. Lines already shown keep their order; a
 * line that comes late (a catch-up read after the tab was away, a game
 * server's batch that committed after newer website lines) goes after the
 * last line that is not newer than it, not at the bottom.
 */
export function mergeLines(
	shown: readonly Entry[],
	fresh: readonly Entry[]
): Entry[] {
	const out = [...shown];
	for (const entry of byTime(fresh)) {
		const time = lineTime(entry);
		let at = out.length;
		while (at > 0 && lineTime(out[at - 1]) > time) {
			at -= 1;
		}
		out.splice(at, 0, entry);
	}
	return out;
}

/**
 * How far before the newest message seen a catch-up read starts. A game
 * server's line gets its id when its batch starts, so it can commit after a
 * website line with a newer id (services/chat/live/feed.ts): reading from
 * the newest id alone could skip it. Lines read twice are dropped by id.
 */
export const CATCH_UP_OVERLAP_S = 30;

const OBJECT_ID = /^[0-9a-f]{24}$/i;

/** The `after` cursor of a catch-up read: `after` moved back by the overlap. */
export function catchUpAfter(after: string | null): string | null {
	if (!(after && OBJECT_ID.test(after))) {
		return after;
	}
	const seconds = Math.max(
		Number.parseInt(after.slice(0, 8), 16) - CATCH_UP_OVERLAP_S,
		0
	);
	return `${seconds.toString(16).padStart(8, "0")}${"0".repeat(16)}`;
}

/**
 * Lines of an earlier read of a channel that a newer read should have and has
 * not: deleted since. Lines from before the newer read starts are left alone.
 */
export function deletedSince(
	earlier: readonly { id: string }[],
	{ hasMore, items }: { hasMore: boolean; items: readonly { id: string }[] }
): string[] {
	const ids = items.map((item) => item.id);
	const has = new Set(ids);
	const start = hasMore ? ids.toSorted()[0] : "";
	return start === undefined
		? []
		: earlier
				.map((item) => item.id)
				.filter((id) => id >= start && !has.has(id));
}
