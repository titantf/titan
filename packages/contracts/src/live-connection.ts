/**
 * Client side of the live stream (`GET /api/live`, see ./live.ts) for clients
 * that read the stream through their own transport: native (XMLHttpRequest)
 * and desktop (a Tauri channel fed by Rust). The web app uses the browser's
 * EventSource instead.
 *
 * One connection at a time. It resumes from the last event id after a drop,
 * backs off with jitter, reports `fallback` after a few failed connects in a
 * row (the caller polls instead) and keeps trying. A server without the
 * stream (404) is tried again only every few minutes. Platform-free: the
 * transport and the timers are injected (bun-tested).
 */
import { parseRetryAfter } from "./http-client";
import {
	isLiveTopic,
	LIVE_HEARTBEAT_MS,
	LIVE_SAFETY_POLL_MS,
	type LiveHint,
	type LiveStreamEvents,
} from "./live";
import { createSseParser, type SseEvent } from "./live-sse";

/**
 * `open`: the server said `ready` and hints flow. `connecting`: opening or
 * between quick retries. `fallback`: several failures in a row, polls take
 * over. `paused`: stopped by the app (background, not started yet).
 */
export type LiveStatus = "connecting" | "open" | "fallback" | "paused";

/** Failed connects in a row (no `ready` in between) before the status turns `fallback`. */
export const LIVE_FAILURES_BEFORE_FALLBACK = 3;
/** First reconnect delay; doubles per failure up to {@link LIVE_RETRY_MAX_MS}. */
export const LIVE_RETRY_BASE_MS = 1000;
export const LIVE_RETRY_MAX_MS = 60_000;
/** No byte (not even a heartbeat) for this long: the connection is dead. */
export const LIVE_IDLE_TIMEOUT_MS = LIVE_HEARTBEAT_MS * 3;
/** A server without the stream (404, 405, 501) is asked again this often. */
export const LIVE_NO_STREAM_RETRY_MS = LIVE_SAFETY_POLL_MS;

const NO_STREAM_STATUSES = new Set([404, 405, 501]);

/** How a connection ended. `status` is the HTTP status, 0 without a response. */
export interface LiveTransportEnd {
	/** `Retry-After` header of an error response. */
	retryAfter: string | null;
	status: number;
}

export interface LiveTransportHandlers {
	/** End of the connection (error, drop or a 2xx that was not an event stream). */
	onEnd: (end: LiveTransportEnd) => void;
	/** A 2xx `text/event-stream` response started. */
	onOpen: () => void;
	/** The next piece of the stream body. */
	onText: (text: string) => void;
}

/** Opens `GET /api/live` sending `lastEventId` as `Last-Event-ID`; returns `close`. */
export interface LiveTransport {
	open: (
		lastEventId: string | null,
		handlers: LiveTransportHandlers
	) => () => void;
}

export interface LiveTimers {
	clear: (handle: unknown) => void;
	set: (run: () => void, ms: number) => unknown;
}

/** The runtime's own `setTimeout` / `clearTimeout`. */
export const systemTimers: LiveTimers = {
	clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
	set: (run, ms) => setTimeout(run, ms),
};

export interface LiveConnectionOptions {
	now?: () => number;
	/** Hints of a `hints` event (unknown topics dropped). */
	onHints: (hints: LiveHint[]) => void;
	/**
	 * Hints may have been missed (`ready` without resume, `reset`), or the
	 * stream now sees other data (signed in or out, #4118): refetch everything
	 * live.
	 */
	onResync: () => void;
	/** 0 to 1, for the back-off jitter. */
	random?: () => number;
	timers?: LiveTimers;
	transport: LiveTransport;
}

export interface LiveConnection {
	/** Last event id seen (sent as `Last-Event-ID` on the next connect). */
	readonly cursor: string | null;
	getStatus: () => LiveStatus;
	/** Reconnect now, e.g. after sign-in or sign-out (no-op while paused). */
	restart: () => void;
	/** Connect (no-op unless paused). */
	start: () => void;
	/** Close and stay closed until `start` (the cursor is kept). */
	stop: () => void;
	subscribe: (listener: () => void) => () => void;
}

/** Reconnect delay after `failures` failed connects in a row, with ±20 % jitter. */
export function liveRetryDelay(
	failures: number,
	baseMs: number,
	random: number
): number {
	const exponent = Math.max(0, failures - 1);
	const delay = Math.min(LIVE_RETRY_MAX_MS, baseMs * 2 ** exponent);
	return Math.round(delay * (0.8 + 0.4 * random));
}

/**
 * Poll interval for a query the stream keeps fresh: `base` while the stream
 * is not open, only the slow safety net while it is.
 */
export const livePoll = (base: number, status: LiveStatus): number =>
	status === "open" ? Math.max(base, LIVE_SAFETY_POLL_MS) : base;

function parseJson<T>(raw: string): T | null {
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

/** The well-formed hints of a `hints` event with a known topic. */
export function readHints(data: string): LiveHint[] {
	const parsed = parseJson<Partial<LiveStreamEvents["hints"]>>(data);
	const hints: unknown = parsed?.hints;
	const list: unknown[] = Array.isArray(hints) ? hints : [];
	const out: LiveHint[] = [];
	for (const item of list) {
		if (!item || typeof item !== "object") {
			continue;
		}
		const { id, topic } = item as { id?: unknown; topic?: unknown };
		if (typeof topic !== "string" || !isLiveTopic(topic)) {
			continue;
		}
		out.push(typeof id === "string" && id !== "" ? { id, topic } : { topic });
	}
	return out;
}

export function createLiveConnection(
	options: LiveConnectionOptions
): LiveConnection {
	const timers = options.timers ?? systemTimers;
	const random = options.random ?? Math.random;
	const now = options.now ?? Date.now;
	const listeners = new Set<() => void>();
	let status: LiveStatus = "paused";
	let cursor: string | null = null;
	/** Scopes of the last `ready` (a change means other data is visible now). */
	let readyScopes: string | null = null;
	let failures = 0;
	let retryBaseMs = LIVE_RETRY_BASE_MS;
	/** Bumped for every connect and stop: callbacks of an older one are ignored. */
	let generation = 0;
	let close: (() => void) | null = null;
	let retryTimer: unknown = null;
	let idleTimer: unknown = null;

	const setStatus = (next: LiveStatus) => {
		if (next === status) {
			return;
		}
		status = next;
		for (const listener of listeners) {
			listener();
		}
	};

	const clearTimers = () => {
		if (retryTimer !== null) {
			timers.clear(retryTimer);
			retryTimer = null;
		}
		if (idleTimer !== null) {
			timers.clear(idleTimer);
			idleTimer = null;
		}
	};

	const closeCurrent = () => {
		generation += 1;
		clearTimers();
		const current = close;
		close = null;
		current?.();
	};

	const handleEvent = (event: SseEvent) => {
		if (event.event === "ready") {
			const ready = parseJson<Partial<LiveStreamEvents["ready"]>>(event.data);
			failures = 0;
			setStatus("open");
			const scopes = ready?.scopes?.toString() ?? readyScopes;
			const scopesChanged = readyScopes !== null && scopes !== readyScopes;
			readyScopes = scopes;
			if (ready?.resumed !== true || scopesChanged) {
				options.onResync();
			}
		} else if (event.event === "hints") {
			const hints = readHints(event.data);
			if (hints.length > 0) {
				options.onHints(hints);
			}
		} else if (event.event === "reset") {
			options.onResync();
		}
	};

	const scheduleRetry = (end: LiveTransportEnd) => {
		failures += 1;
		let delay: number;
		if (NO_STREAM_STATUSES.has(end.status)) {
			failures = Math.max(failures, LIVE_FAILURES_BEFORE_FALLBACK);
			delay = LIVE_NO_STREAM_RETRY_MS;
		} else {
			delay = liveRetryDelay(failures, retryBaseMs, random());
			const asked = parseRetryAfter(end.retryAfter, now());
			if (asked !== undefined) {
				delay = Math.max(delay, asked);
			}
		}
		setStatus(
			failures >= LIVE_FAILURES_BEFORE_FALLBACK ? "fallback" : "connecting"
		);
		retryTimer = timers.set(connect, delay);
	};

	function connect() {
		closeCurrent();
		const gen = generation;
		const live = () => gen === generation;
		const parser = createSseParser(cursor ?? "");
		if (failures < LIVE_FAILURES_BEFORE_FALLBACK) {
			setStatus("connecting");
		}
		const end = (result: LiveTransportEnd) => {
			if (!live()) {
				return;
			}
			closeCurrent();
			scheduleRetry(result);
		};
		const armIdle = () => {
			if (idleTimer !== null) {
				timers.clear(idleTimer);
			}
			idleTimer = timers.set(
				() => end({ retryAfter: null, status: 0 }),
				LIVE_IDLE_TIMEOUT_MS
			);
		};
		const handlers: LiveTransportHandlers = {
			onEnd: end,
			onOpen: () => {
				if (live()) {
					armIdle();
				}
			},
			onText: (text) => {
				if (!live()) {
					return;
				}
				armIdle();
				for (const event of parser.feed(text)) {
					cursor = parser.lastEventId || null;
					handleEvent(event);
					if (!live()) {
						return;
					}
				}
				cursor = parser.lastEventId || null;
				retryBaseMs = parser.retryMs ?? retryBaseMs;
			},
		};
		// Counts from the connect on: a weak network may never answer it.
		armIdle();
		const closeThis = options.transport.open(cursor, handlers);
		if (live()) {
			close = closeThis;
		} else {
			closeThis();
		}
	}

	return {
		get cursor() {
			return cursor;
		},
		getStatus: () => status,
		restart() {
			if (status === "paused") {
				return;
			}
			failures = 0;
			connect();
		},
		start() {
			if (status !== "paused") {
				return;
			}
			failures = 0;
			connect();
		},
		stop() {
			closeCurrent();
			setStatus("paused");
		},
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
	};
}
