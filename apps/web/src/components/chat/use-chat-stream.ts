"use client";

import type { ChatStreamEvents } from "@hype/contracts/chat";
import { useEffect, useRef, useState } from "react";

import {
	afterFailure,
	parseData,
	STREAM_CHECK_MS,
	STREAM_HIDDEN_MS,
	type StreamStatus,
	streamLoss,
	streamRetryDelay,
	streamStale,
	streamUrl,
} from "@/components/chat/chat-stream";

/** What the channel does with each live event. */
export interface ChatStreamHandlers {
	/** The viewer blocked or unblocked someone, here or on another device. */
	onBlocks: (data: ChatStreamEvents["blocks"]) => void;
	onDelete: (data: ChatStreamEvents["delete"]) => void;
	/** A map started on the channel's server. */
	onMap: (data: ChatStreamEvents["map"]) => void;
	/** Everyone in the channel now: replaces the member list. */
	onMembers: (data: ChatStreamEvents["members"]) => void;
	onMessage: (data: ChatStreamEvents["message"]) => void;
	onPresence: (data: ChatStreamEvents["presence"]) => void;
	/**
	 * Read what the stream may not have delivered: after a reconnect, or when
	 * the stream could not replay what was missed.
	 */
	onResync: () => void;
	onTyping: (data: ChatStreamEvents["typing"]) => void;
}

interface Options {
	channelId: string;
	/** False until the channel's first load is in (it gives `live`). */
	enabled: boolean;
	handlers: ChatStreamHandlers;
	/** The channel list's stream: messages, deletes and blocks only. */
	list?: boolean;
	/** Stream cursor from the channel's first load. */
	live: string | null;
}

/**
 * Listen to one channel's live stream. The browser reconnects by itself and
 * resumes from the last event it saw; after a few failed or silent connects in
 * a row the status turns `fallback` (the caller polls instead) until the
 * stream is back; it is tried again within a minute.
 *
 * The browser does not notice a connection that died without closing (a
 * laptop waking from sleep, a phone that changed networks): the stream is
 * replaced when no event, not even the server's 15 s `ping`, came for a
 * while, when the device slept, when the network comes back and when the
 * page is shown again with a stream that is down or silent.
 *
 * A tab that stays hidden closes its stream after a few minutes; shown again
 * it resumes from the last cursor.
 */
export function useChatStream({
	channelId,
	enabled,
	handlers,
	list = false,
	live,
}: Options): StreamStatus {
	const [status, setStatus] = useState<StreamStatus>("connecting");
	const handlersRef = useRef(handlers);
	handlersRef.current = handlers;
	/** Last cursor seen, so a stream opened again resumes where it left. */
	const lastId = useRef<string | null>(null);
	const liveRef = useRef(live);
	liveRef.current = live;

	useEffect(() => {
		if (!enabled) {
			return;
		}
		if (typeof EventSource === "undefined") {
			setStatus("fallback");
			return;
		}
		// A new channel starts from its own first load, not the old cursor.
		lastId.current = null;
		let source: EventSource | null = null;
		let retry: ReturnType<typeof setTimeout> | undefined;
		let pause: ReturnType<typeof setTimeout> | undefined;
		/** The tab has been hidden for a while: no stream until it is shown. */
		let paused = false;
		/** Failed or silent connections since the last `ready`. */
		let failures = 0;
		let stopped = false;
		/** When the current connection last sent anything (or was opened). */
		let lastEvent = Date.now();
		let lastCheck: number | null = null;

		const on = <K extends keyof ChatStreamEvents>(
			es: EventSource,
			name: K,
			run: (data: ChatStreamEvents[K]) => void
		) => {
			es.addEventListener(name, (event) => {
				if (es !== source) {
					return;
				}
				lastEvent = Date.now();
				const message = event as MessageEvent;
				if (message.lastEventId) {
					lastId.current = message.lastEventId;
				}
				const data = parseData<ChatStreamEvents[K]>(message.data);
				if (data) {
					run(data);
				}
			});
		};

		const connect = () => {
			if (stopped) {
				return;
			}
			// A try from the fallback stays `fallback`: the caller polls until
			// the stream is back.
			setStatus(afterFailure(failures).status);
			lastEvent = Date.now();
			const es = new EventSource(
				streamUrl(channelId, lastId.current ?? liveRef.current, list),
				{ withCredentials: true }
			);
			source = es;
			on(es, "ready", (data) => {
				failures = 0;
				setStatus("live");
				// A reconnect replays what was missed from the last cursor, so no
				// second read then. A server that restarted or no longer holds the
				// cursor says `resumed: false`: reload the channel.
				if (!data.resumed) {
					handlersRef.current.onResync();
				}
			});
			on(es, "ping", () => undefined);
			on(es, "reset", () => handlersRef.current.onResync());
			on(es, "blocks", (data) => handlersRef.current.onBlocks(data));
			on(es, "message", (data) => handlersRef.current.onMessage(data));
			on(es, "delete", (data) => handlersRef.current.onDelete(data));
			on(es, "map", (data) => handlersRef.current.onMap(data));
			on(es, "presence", (data) => handlersRef.current.onPresence(data));
			on(es, "members", (data) => handlersRef.current.onMembers(data));
			on(es, "typing", (data) => handlersRef.current.onTyping(data));
			es.addEventListener("error", () => {
				if (es !== source) {
					return;
				}
				failures += 1;
				const next = afterFailure(failures);
				setStatus(next.status);
				// CLOSED: the browser gave up (an HTTP error such as 401 or 429).
				if (next.fallback || es.readyState === EventSource.CLOSED) {
					es.close();
					source = null;
					retry = setTimeout(connect, streamRetryDelay(next.fallback));
				}
			});
		};

		/** Drop the current connection (or a pending retry) and open a new one now. */
		const reconnect = () => {
			if (stopped) {
				return;
			}
			clearTimeout(retry);
			source?.close();
			source = null;
			paused = false;
			connect();
		};

		// Background tabs run timers late on purpose (and their events still
		// arrive): judge the stream only while the page is shown.
		const check = setInterval(() => {
			const now = Date.now();
			const loss = streamLoss(lastEvent, lastCheck, now);
			lastCheck = now;
			if (document.hidden || !source || !loss) {
				return;
			}
			// Silent while the device was awake: something on the way holds the
			// stream back without an error. It counts as a failed connect.
			if (loss === "silent") {
				failures += 1;
			}
			reconnect();
		}, STREAM_CHECK_MS);

		/** Hidden for long enough: let go of the stream. */
		const waitHidden = () => {
			clearTimeout(pause);
			pause = setTimeout(() => {
				paused = true;
				clearTimeout(retry);
				source?.close();
				source = null;
			}, STREAM_HIDDEN_MS);
		};

		/** The page is shown again: a stream that is down or silent is replaced. */
		const back = () => {
			if (document.hidden) {
				waitHidden();
				return;
			}
			clearTimeout(pause);
			lastCheck = Date.now();
			if (
				!source ||
				source.readyState === EventSource.CLOSED ||
				streamStale(lastEvent, null, Date.now())
			) {
				reconnect();
			}
		};

		const online = () => {
			if (!paused) {
				reconnect();
			}
		};

		document.addEventListener("visibilitychange", back);
		window.addEventListener("focus", back);
		// Back online: the old connection went with the network.
		window.addEventListener("online", online);
		if (document.hidden) {
			waitHidden();
		}
		connect();
		return () => {
			stopped = true;
			clearTimeout(retry);
			clearTimeout(pause);
			clearInterval(check);
			document.removeEventListener("visibilitychange", back);
			window.removeEventListener("focus", back);
			window.removeEventListener("online", online);
			source?.close();
		};
	}, [channelId, enabled, list]);

	return status;
}
