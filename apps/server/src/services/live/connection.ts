// One open live stream: what a viewer's `GET /api/live` writes from the
// moment it opens until it ends. Independent of HTTP (the route hands in a
// sink), so every rule here is tested without a socket.
//
// - First frame `ready` (cursor, whether the client's cursor was replayed,
//   the viewer's scopes), then the hints the client missed, then live hints.
// - Hints are coalesced per topic (LIVE_COALESCE_MS) and paced per topic
//   (./pacing.ts); many ids of one topic become one hint for the topic.
// - One write at a time. While a write waits on a slow client nothing is
//   queued behind it: changes keep collapsing into the pending set, which
//   cannot grow past (topics x ids). A write that does not finish within
//   `stallMs` ends the stream.
// - The SSE id of every frame is a cursor the client may resume from without
//   missing a hint: the position before the oldest hint still pending.
// - A comment line every `heartbeatMs` keeps every proxy hop open and moves
//   the client's cursor on while nothing changes.
// - The stream ends after `maxAgeMs`; the client reconnects and the session
//   is checked again.
import {
	LIVE_COALESCE_MS,
	LIVE_HEARTBEAT_MS,
	type LiveHint,
	type LiveStreamEvents,
	type LiveTopic,
} from "@hype/contracts/live";

import { type LiveViewer, mayReceive, scopesOf } from "./audience";
import type { LiveHub, LiveHubEntry } from "./hub";
import { liveTopicGap } from "./pacing";

/**
 * A stream ends after this long at the latest (the route shortens it to the
 * session's own end and spreads it over the last fifth, so streams opened
 * together do not return together).
 */
export const LIVE_STREAM_MAX_AGE_MS = 30 * 60_000;
/** A write that takes longer than this means the client does not read. */
export const LIVE_STREAM_STALL_MS = 30_000;
/** Delay the browser waits before it reconnects (SSE `retry:`). */
export const LIVE_RECONNECT_MS = 3000;
/** More pending ids of one topic than this become one hint for the topic. */
export const LIVE_MAX_IDS_PER_TOPIC = 20;

export type LiveCloseReason =
	/** The client went away. */
	| "client"
	/** The hint feed stopped (clients fall back to polling). */
	| "feed"
	| "max-age"
	/** The session ended, or the viewer's role changed. */
	| "session"
	| "shutdown"
	/** The client did not read. */
	| "stalled"
	| "write-error";

/** Where frames go (the HTTP response body). Resolves once the bytes are taken. */
export interface LiveSink {
	write: (text: string) => Promise<unknown>;
}

export interface LiveConnectionOptions {
	coalesceMs?: number;
	/** Minimum time between two frames naming `topic` (default ./pacing.ts). */
	gapOf?: (topic: LiveTopic) => number;
	heartbeatMs?: number;
	hub: LiveHub;
	maxAgeMs?: number;
	now?: () => number;
	/**
	 * How long ago the client's page began to load. Without a cursor the
	 * stream continues from there: the page read nothing before that.
	 */
	pageAgeMs?: number;
	/** Cursor to continue from (`Last-Event-ID`, else the `live` query). */
	resumeFrom?: string | null;
	sink: LiveSink;
	stallMs?: number;
	viewer: LiveViewer;
}

export interface LiveConnection {
	close: (reason: LiveCloseReason) => void;
	/** Resolves with the reason once the stream has ended. */
	closed: Promise<LiveCloseReason>;
	/** Pending topics and whether a write is in flight (tests, metrics). */
	stats: () => { pendingTopics: number; writing: boolean };
}

interface PendingTopic {
	/** Sequence of the oldest change not sent yet. */
	firstSeq: number;
	/** Record ids, or null for the whole topic. */
	ids: Set<string> | null;
	/** When the first of these changes arrived. */
	since: number;
}

interface SseFrame {
	data: unknown;
	event: keyof LiveStreamEvents;
	id: string;
	retry?: number;
}

/** One Server-Sent Event. The data is JSON on one line. */
export const sseFrame = ({ data, event, id, retry }: SseFrame): string =>
	`${retry === undefined ? "" : `retry: ${retry}\n`}event: ${event}\nid: ${id}\ndata: ${JSON.stringify(data)}\n\n`;

/** A comment line that carries the cursor (no event is dispatched). */
export const sseHeartbeat = (id: string): string => `id: ${id}\n: hb\n\n`;

export function openLiveConnection(
	options: LiveConnectionOptions
): LiveConnection {
	const { hub, sink, viewer } = options;
	const coalesceMs = options.coalesceMs ?? LIVE_COALESCE_MS;
	const heartbeatMs = options.heartbeatMs ?? LIVE_HEARTBEAT_MS;
	const maxAgeMs = options.maxAgeMs ?? LIVE_STREAM_MAX_AGE_MS;
	const stallMs = options.stallMs ?? LIVE_STREAM_STALL_MS;
	const gapOf = options.gapOf ?? liveTopicGap;
	const now = options.now ?? Date.now;

	const pending = new Map<LiveTopic, PendingTopic>();
	const lastSent = new Map<LiveTopic, number>();
	/** Sequence of a `reset` not sent yet. */
	let resetSeq: number | null = null;
	let writing = false;
	let ended = false;
	let flushTimer: ReturnType<typeof setTimeout> | null = null;
	/** When the armed flush timer fires. */
	let flushDue = 0;
	let stallTimer: ReturnType<typeof setTimeout> | null = null;
	let heartbeat: ReturnType<typeof setInterval> | null = null;
	let maxAge: ReturnType<typeof setTimeout> | null = null;
	let unsubscribe: () => void = () => undefined;
	let resolveClosed: (reason: LiveCloseReason) => void = () => undefined;
	const closed = new Promise<LiveCloseReason>((resolve) => {
		resolveClosed = resolve;
	});

	const close = (reason: LiveCloseReason) => {
		if (ended) {
			return;
		}
		ended = true;
		for (const timer of [flushTimer, stallTimer, maxAge]) {
			if (timer) {
				clearTimeout(timer);
			}
		}
		if (heartbeat) {
			clearInterval(heartbeat);
		}
		unsubscribe();
		pending.clear();
		resolveClosed(reason);
	};

	/** The newest position the client may resume from without missing a hint. */
	const safeCursor = (): string => {
		let seq = hub.head();
		for (const topic of pending.values()) {
			seq = Math.min(seq, topic.firstSeq - 1);
		}
		if (resetSeq !== null) {
			seq = Math.min(seq, resetSeq - 1);
		}
		return hub.cursor(seq);
	};

	const write = (text: string) => {
		writing = true;
		stallTimer = setTimeout(() => close("stalled"), stallMs);
		stallTimer.unref?.();
		const settle = () => {
			if (stallTimer) {
				clearTimeout(stallTimer);
				stallTimer = null;
			}
			writing = false;
		};
		let result: Promise<unknown>;
		try {
			result = sink.write(text);
		} catch (error) {
			result = Promise.reject(error);
		}
		result.then(
			() => {
				settle();
				schedule();
			},
			() => {
				settle();
				close("write-error");
			}
		);
	};

	const eligibleAt = (topic: LiveTopic, entry: PendingTopic): number => {
		const sent = lastSent.get(topic);
		return Math.max(
			entry.since + coalesceMs,
			sent === undefined ? 0 : sent + gapOf(topic)
		);
	};

	const flush = () => {
		flushTimer = null;
		if (ended || writing) {
			return; // the write in flight schedules the next flush
		}
		if (resetSeq !== null) {
			const live = hub.cursor(resetSeq);
			resetSeq = null;
			write(sseFrame({ data: { live }, event: "reset", id: live }));
			return;
		}
		const at = now();
		const hints: LiveHint[] = [];
		for (const [topic, entry] of pending) {
			if (at < eligibleAt(topic, entry)) {
				continue;
			}
			if (entry.ids === null) {
				hints.push({ topic });
			} else {
				for (const id of entry.ids) {
					hints.push({ id, topic });
				}
			}
			pending.delete(topic);
			lastSent.set(topic, at);
		}
		if (hints.length === 0) {
			schedule();
			return;
		}
		write(sseFrame({ data: { hints }, event: "hints", id: safeCursor() }));
	};

	function schedule() {
		if (ended || writing) {
			return;
		}
		let due = resetSeq === null ? Number.POSITIVE_INFINITY : 0;
		for (const [topic, entry] of pending) {
			due = Math.min(due, eligibleAt(topic, entry));
		}
		if (due === Number.POSITIVE_INFINITY) {
			return;
		}
		if (flushTimer) {
			if (due >= flushDue) {
				return; // the armed timer comes first
			}
			clearTimeout(flushTimer);
		}
		flushDue = due;
		flushTimer = setTimeout(flush, Math.max(0, due - now()));
		flushTimer.unref?.();
	}

	/** Take one hub entry: `since` is when it counts as having arrived. */
	const take = (entry: LiveHubEntry, since: number) => {
		const { event } = entry;
		if (event.kind === "reset") {
			// Everything before the reset is covered by it.
			pending.clear();
			resetSeq = entry.seq;
			return;
		}
		if (!mayReceive(viewer, event)) {
			return;
		}
		const current = pending.get(event.topic);
		if (!current) {
			pending.set(event.topic, {
				firstSeq: entry.seq,
				ids: event.id === undefined ? null : new Set([event.id]),
				since,
			});
			return;
		}
		if (event.id === undefined) {
			current.ids = null;
		} else if (current.ids) {
			current.ids.add(event.id);
			if (current.ids.size > LIVE_MAX_IDS_PER_TOPIC) {
				current.ids = null;
			}
		}
	};

	// No await between reading the replay and subscribing: no entry can fall
	// between the two, and none is taken twice.
	const { pageAgeMs, resumeFrom } = options;
	const from =
		resumeFrom || pageAgeMs === undefined
			? hub.parse(resumeFrom)
			: hub.positionAt(pageAgeMs);
	const missed = from === null ? null : hub.since(from);
	const resumed =
		missed !== null && !missed.some((entry) => entry.event.kind === "reset");
	unsubscribe = hub.subscribe((entry) => {
		if (ended) {
			return;
		}
		take(entry, now());
		schedule();
	});
	if (resumed) {
		// Replayed hints are the viewer's own past: they go out right after
		// `ready`, filtered by who the viewer is NOW.
		for (const entry of missed ?? []) {
			take(entry, Number.NEGATIVE_INFINITY);
		}
	}
	const ready: LiveStreamEvents["ready"] = {
		live: hub.cursor(),
		resumed,
		scopes: scopesOf(viewer),
	};
	write(
		sseFrame({
			data: ready,
			event: "ready",
			id: safeCursor(),
			retry: LIVE_RECONNECT_MS,
		})
	);

	heartbeat = setInterval(() => {
		if (!(ended || writing)) {
			write(sseHeartbeat(safeCursor()));
		}
	}, heartbeatMs);
	heartbeat.unref?.();
	maxAge = setTimeout(() => close("max-age"), maxAgeMs);
	maxAge.unref?.();

	return {
		close,
		closed,
		stats: () => ({ pendingTopics: pending.size, writing }),
	};
}
