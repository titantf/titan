// The live stream of one chat channel (`GET /api/chat/stream`, Server-Sent
// Events), as the website's use-chat-stream.ts. Rust opens it (chat.rs
// `chat_stream`: the webview's CSP allows only IPC and the session cookie
// stays in Rust) and passes the body over a channel; this file parses it and
// resumes from the last event id. After three failed connects in a row the
// status turns `fallback` (the feed polls instead) and the stream is tried
// again within a minute until it opens. Platform-free (bun-tested); the Tauri
// transport is chat-transport.ts.
import type { ChatStreamEvents, MessagesResponse } from "@hype/contracts/chat";
import { parseRetryAfter } from "@hype/contracts/http-client";
import type {
	LiveTimers,
	LiveTransportEnd,
} from "@hype/contracts/live-connection";
import { systemTimers } from "@hype/contracts/live-connection";
import type { SseEvent } from "@hype/contracts/live-sse";
import { createSseParser } from "@hype/contracts/live-sse";

/** `live`: events flow; `fallback`: the feed polls (the website's StreamStatus). */
export type StreamStatus = "connecting" | "live" | "fallback";

/** Failed connects in a row (no `ready` in between) before polling takes over. */
export const STREAM_FAILURES_BEFORE_FALLBACK = 3;
/** While polling as a fallback, the longest wait before the stream again. */
export const STREAM_RETRY_AFTER_FALLBACK_MS = 60_000;
/** Middle reconnect delay unless the server asked for another (`retry:`, `Retry-After`). */
export const STREAM_RETRY_MS = 3000;
/** No byte, not even the 15 s heartbeat, for this long: the connection is dead. */
export const STREAM_IDLE_MS = 45_000;
/** Pages one catch-up reads at most (the website's limit). */
export const CATCH_UP_MAX_PAGES = 20;

/** What the channel does with each live event. */
export interface ChatStreamHandlers {
	/** The players hidden from the viewer now, after a block or an unblock. */
	onBlocks?: (data: ChatStreamEvents["blocks"]) => void;
	onDelete: (data: ChatStreamEvents["delete"]) => void;
	/** A map started on the channel's server (in Global: a public server's new map). */
	onMap: (data: ChatStreamEvents["map"]) => void;
	/** Everyone in the channel now: replaces the list. */
	onMembers: (data: ChatStreamEvents["members"]) => void;
	onMessage: (data: ChatStreamEvents["message"]) => void;
	onPresence: (data: ChatStreamEvents["presence"]) => void;
	/** The stream could not replay what was missed: catch up another way. */
	onResync: () => void;
	onStatus: (status: StreamStatus) => void;
}

export interface ChatTransportHandlers {
	onEnd: (end: LiveTransportEnd) => void;
	onOpen: () => void;
	onText: (text: string) => void;
}

/** Opens one connection to a channel's stream; returns `close`. */
export interface ChatTransport {
	open: (
		target: {
			channel: string;
			lastEventId: string | null;
			/** The channel list's own stream, apart from the open channel's. */
			list?: true;
			live: string | null;
		},
		handlers: ChatTransportHandlers
	) => () => void;
}

interface Options {
	channel: string;
	handlers: ChatStreamHandlers;
	/** For the list of channels: its messages, and nobody shows as here. */
	list?: boolean;
	/** Stream cursor from the channel's first load (`cursor.live`). */
	live: string | null;
	now?: () => number;
	/** 0 to 1, spreads the reconnects. */
	random?: () => number;
	timers?: LiveTimers;
	transport: ChatTransport;
}

function parseData<T>(raw: string): T | null {
	try {
		return JSON.parse(raw) as T;
	} catch {
		return null;
	}
}

function dispatch(event: SseEvent, handlers: ChatStreamHandlers): boolean {
	switch (event.event) {
		case "message": {
			const data = parseData<ChatStreamEvents["message"]>(event.data);
			if (data?.item) {
				handlers.onMessage(data);
			}
			return false;
		}
		case "blocks": {
			const data = parseData<ChatStreamEvents["blocks"]>(event.data);
			if (data?.hidden) {
				handlers.onBlocks?.(data);
			}
			return false;
		}
		case "delete": {
			const data = parseData<ChatStreamEvents["delete"]>(event.data);
			if (data?.id) {
				handlers.onDelete(data);
			}
			return false;
		}
		case "map": {
			const data = parseData<ChatStreamEvents["map"]>(event.data);
			if (data?.item) {
				handlers.onMap(data);
			}
			return false;
		}
		case "members": {
			const data = parseData<ChatStreamEvents["members"]>(event.data);
			if (data?.players) {
				handlers.onMembers(data);
			}
			return false;
		}
		case "presence": {
			const data = parseData<ChatStreamEvents["presence"]>(event.data);
			if (data?.item) {
				handlers.onPresence(data);
			}
			return false;
		}
		case "reset":
			handlers.onResync();
			return false;
		case "ready": {
			const data = parseData<ChatStreamEvents["ready"]>(event.data);
			if (data?.resumed !== true) {
				handlers.onResync();
			}
			return true;
		}
		default:
			// `typing` is not shown (the website does not show it either).
			return false;
	}
}

/**
 * How long to wait before the stream is opened again. Every window gets
 * another wait, so that those who were refused together do not come back
 * together (titantf/titan#2094). The website's `streamRetryDelay`.
 */
export function streamRetryDelay(fallback: boolean, random: number): number {
	return Math.round(
		fallback
			? STREAM_RETRY_AFTER_FALLBACK_MS * (0.5 + 0.5 * random)
			: STREAM_RETRY_MS * (0.5 + random)
	);
}

/** Listens to one channel until the returned `stop` is called. */
export function openChatStream({
	channel,
	handlers,
	list,
	live,
	now = Date.now,
	random = Math.random,
	timers = systemTimers,
	transport,
}: Options): () => void {
	let status: StreamStatus | null = null;
	let failures = 0;
	let stopped = false;
	let generation = 0;
	let lastEventId: string | null = null;
	/** What the server asked for (`retry:`, spread already), else our own wait. */
	let retryMs: number | null = null;
	let close: (() => void) | null = null;
	let retry: unknown = null;
	let idle: unknown = null;

	const setStatus = (next: StreamStatus) => {
		if (next !== status) {
			status = next;
			handlers.onStatus(next);
		}
	};
	const clearTimer = (handle: unknown) => {
		if (handle !== null) {
			timers.clear(handle);
		}
	};
	const closeCurrent = () => {
		generation += 1;
		clearTimer(idle);
		idle = null;
		const current = close;
		close = null;
		current?.();
	};

	function connect() {
		retry = null;
		if (stopped) {
			return;
		}
		closeCurrent();
		const mine = generation;
		const current = () => mine === generation && !stopped;
		const parser = createSseParser(lastEventId ?? "");
		if (failures < STREAM_FAILURES_BEFORE_FALLBACK) {
			setStatus("connecting");
		}
		const end = (result: LiveTransportEnd) => {
			if (!current()) {
				return;
			}
			closeCurrent();
			failures += 1;
			const fallback = failures >= STREAM_FAILURES_BEFORE_FALLBACK;
			let delay = streamRetryDelay(fallback, random());
			if (retryMs !== null && !fallback) {
				delay = retryMs;
			}
			const asked = parseRetryAfter(result.retryAfter, now());
			if (asked !== undefined) {
				delay = Math.max(delay, asked);
			}
			setStatus(fallback ? "fallback" : "connecting");
			retry = timers.set(connect, delay);
		};
		const armIdle = () => {
			clearTimer(idle);
			idle = timers.set(
				() => end({ retryAfter: null, status: 0 }),
				STREAM_IDLE_MS
			);
		};
		const closeThis = transport.open(
			{ channel, lastEventId, live, ...(list ? { list: true } : {}) },
			{
				onEnd: end,
				onOpen: () => {
					if (current()) {
						armIdle();
					}
				},
				onText: (text) => {
					if (!current()) {
						return;
					}
					armIdle();
					for (const event of parser.feed(text)) {
						lastEventId = parser.lastEventId || lastEventId;
						if (dispatch(event, handlers)) {
							failures = 0;
							setStatus("live");
						}
						if (!current()) {
							return;
						}
					}
					lastEventId = parser.lastEventId || lastEventId;
					retryMs = parser.retryMs ?? retryMs;
				},
			}
		);
		if (current()) {
			close = closeThis;
		} else {
			closeThis();
		}
	}

	connect();
	return () => {
		stopped = true;
		clearTimer(retry);
		retry = null;
		closeCurrent();
	};
}

/**
 * Reads everything that came after `after`, page by page and oldest first.
 * Each page is applied before the next is asked, so a later one that fails
 * loses nothing. Once `stopped`, an answer still on its way is dropped.
 */
export async function readGap<
	T extends Pick<MessagesResponse, "cursor" | "hasMore">,
>({
	after,
	apply,
	read,
	stopped,
}: {
	after: string | null;
	apply: (data: T) => void;
	read: (after: string | null) => Promise<T>;
	stopped: () => boolean;
}): Promise<void> {
	let from = after;
	for (let page = 0; page < CATCH_UP_MAX_PAGES; page += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: each page starts where the last ended
		const data = await read(from);
		if (stopped()) {
			return;
		}
		apply(data);
		const next = data.cursor.after;
		if (!(data.hasMore && next) || next === from) {
			return;
		}
		from = next;
	}
}
