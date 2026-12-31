"use client";

import {
	CHAT_READS_MAX,
	type ChatReadMarks,
} from "@hype/contracts/chat-limits";
import type { ChatReadsBody } from "@hype/contracts/chat-reads";

import { api } from "@/lib/api-client";

/**
 * How far the viewer has read each channel, kept in this browser's
 * localStorage for each player apart: the time each channel was last read,
 * and `since`, the first visit, so history older than that never counts as
 * unread. Shared by the chat page and the mini chat through one store. `key` is
 * the viewer's own (`useAccountKey(CHAT_READS)`); while it is null, the account
 * still loading, marks last as long as the page.
 *
 * The account keeps marks too (titantf/titan#2155). Its marks come with the
 * channel list and with an opened channel (`takeAccountReads`); the ones this
 * browser moves are sent now and then, never one request a message.
 */
export const CHAT_READS = "hype.chat.reads";
/** Keep the store small: drop marks older than this. */
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;
/** A mark that moved waits this long for others, then all go in one request. */
const SEND_AFTER_MS = 15_000;

interface Reads {
	reads: Record<string, string>;
	since: string;
}

type Key = string | null;

const cached = new Map<Key, Reads>();

function load(key: Key): Reads {
	const known = cached.get(key);
	if (known) {
		return known;
	}
	try {
		const text = key && localStorage.getItem(key);
		const raw = JSON.parse(text || "null") as Reads | null;
		if (raw && typeof raw.since === "string" && raw.reads) {
			cached.set(key, raw);
			return raw;
		}
	} catch {
		// Corrupt or blocked storage: start fresh below.
	}
	const fresh: Reads = { reads: {}, since: new Date().toISOString() };
	save(key, fresh);
	return fresh;
}

function save(key: Key, next: Reads): void {
	cached.set(key, next);
	if (key === null) {
		return;
	}
	try {
		localStorage.setItem(key, JSON.stringify(next));
	} catch {
		// Private mode or full storage: unread state lives for this tab only.
	}
}

/** The read mark of a channel (its last read time, or the first visit). */
const readMark = (state: Reads, channelId: string): string =>
	state.reads[channelId] ?? state.since;

/**
 * The read mark of `channelId` in this browser: an opened channel puts its
 * "New messages" divider above the first message from someone else after it.
 */
export const channelReadMark = (key: Key, channelId: string): string =>
	readMark(load(key), channelId);

/** Marks moved in this tab that the account does not have yet. */
const unsent = new Map<string, string>();
let sending: ReturnType<typeof setTimeout> | null = null;
let watching = false;
/** Signed in: only then there are marks to add to. */
let kept = false;

/** Send the waiting marks. `last`: the page may be gone before the answer. */
function send(last = false): void {
	if (sending) {
		clearTimeout(sending);
		sending = null;
	}
	const batch = [...unsent].slice(0, CHAT_READS_MAX);
	if (batch.length === 0) {
		return;
	}
	for (const [channel] of batch) {
		unsent.delete(channel);
	}
	const body: ChatReadsBody = {
		reads: batch.map(([channel, readAt]) => ({ channel, readAt })),
	};
	api
		.put("/api/chat/reads", body, { idempotencyKey: false, keepalive: last })
		.catch(() => {
			// Offline or refused: they go along with the next mark that moves.
			for (const [channel, readAt] of batch) {
				if ((unsent.get(channel) ?? "") < readAt) {
					unsent.set(channel, readAt);
				}
			}
		});
}

function sendLater(channelId: string, at: string): void {
	if (!kept) {
		return;
	}
	unsent.set(channelId, at);
	sending ??= setTimeout(send, SEND_AFTER_MS);
	if (!watching) {
		watching = true;
		// The other device is often picked up right after this one.
		document.addEventListener("visibilitychange", () => {
			if (document.hidden) {
				send(true);
			}
		});
	}
}

/** Mark `channelId` read up to `at` (ISO), never moving a mark backwards. */
export function markRead(key: Key, channelId: string, at: string): void {
	if (readMark(load(key), channelId) >= at) {
		return;
	}
	move(key, { [channelId]: at });
	sendLater(channelId, at);
}

/**
 * The account's marks, from a channel list or an opened channel: a channel
 * read further on another device counts as read here too.
 */
export function takeAccountReads(
	key: Key,
	reads: ChatReadMarks["reads"]
): void {
	kept = Boolean(reads);
	const state = load(key);
	const further = Object.entries(reads ?? {}).filter(
		([id, at]) => at > readMark(state, id)
	);
	if (further.length > 0) {
		move(key, Object.fromEntries(further));
	}
}

/** Store marks that moved on. */
function move(key: Key, marks: Record<string, string>): void {
	const state = load(key);
	const cutoff = new Date(Date.now() - KEEP_MS).toISOString();
	const reads: Record<string, string> = {};
	for (const [id, mark] of Object.entries(state.reads)) {
		if (mark >= cutoff) {
			reads[id] = mark;
		}
	}
	save(key, { ...state, reads: { ...reads, ...marks } });
}
