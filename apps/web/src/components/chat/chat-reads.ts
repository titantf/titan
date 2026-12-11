"use client";

import type { ChatChannel } from "@hype/contracts/chat";
import { useCallback, useSyncExternalStore } from "react";

/**
 * Which channels have messages the viewer has not seen, kept per browser in
 * localStorage (`hype.chat.reads`): the time each channel was last read,
 * and `since`, the first visit, so history older than that never counts as
 * unread. Shared by the chat page and the mini chat through one store.
 */
const KEY = "hype.chat.reads";
/** Keep the store small: drop marks older than this. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

interface Reads {
	reads: Record<string, string>;
	since: string;
}

const listeners = new Set<() => void>();
let cached: Reads | null = null;

function load(): Reads {
	if (cached) {
		return cached;
	}
	try {
		const raw = JSON.parse(localStorage.getItem(KEY) ?? "null") as Reads | null;
		if (raw && typeof raw.since === "string" && raw.reads) {
			cached = raw;
			return raw;
		}
	} catch {
		// Corrupt or blocked storage: start fresh below.
	}
	cached = { reads: {}, since: new Date().toISOString() };
	save(cached);
	return cached;
}

function save(next: Reads): void {
	try {
		localStorage.setItem(KEY, JSON.stringify(next));
	} catch {
		// Private mode or full storage: unread state lives for this tab only.
	}
}

/** The read mark of a channel (its last read time, or the first visit). */
export const readMark = (state: Reads, channelId: string): string =>
	state.reads[channelId] ?? state.since;

/** True when `channel` has a message from someone else newer than its mark. */
export function isUnread(state: Reads, channel: ChatChannel): boolean {
	const { last } = channel;
	return Boolean(last && !last.mine && last.at > readMark(state, channel.id));
}

/** Mark `channelId` read up to `at` (ISO), never moving a mark backwards. */
export function markRead(channelId: string, at: string): void {
	const state = load();
	if (readMark(state, channelId) >= at) {
		return;
	}
	const cutoff = new Date(Date.now() - KEEP_MS).toISOString();
	const reads: Record<string, string> = {};
	for (const [id, mark] of Object.entries(state.reads)) {
		if (mark >= cutoff) {
			reads[id] = mark;
		}
	}
	reads[channelId] = at;
	cached = { ...state, reads };
	save(cached);
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void): () => void {
	listeners.add(listener);
	const onStorage = (event: StorageEvent) => {
		if (event.key === KEY) {
			cached = null;
			listener();
		}
	};
	window.addEventListener("storage", onStorage);
	return () => {
		listeners.delete(listener);
		window.removeEventListener("storage", onStorage);
	};
}

const SERVER_STATE: Reads = { reads: {}, since: "9999" };

/** `unread(channel)` for the current read marks; re-renders when they change. */
export function useChatReads(): (channel: ChatChannel) => boolean {
	const state = useSyncExternalStore(subscribe, load, () => SERVER_STATE);
	return useCallback((channel) => isUnread(state, channel), [state]);
}
