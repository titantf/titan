"use client";

import type { ChatStreamEvents } from "@hype/contracts/chat";
import { useEffect, useRef, useState } from "react";
import type { StreamStatus } from "./chat-stream";
import {
	afterFailure,
	parseData,
	STREAM_RETRY_AFTER_FALLBACK_MS,
	streamUrl,
} from "./chat-stream";

/** What the channel does with each live event. */
export interface ChatStreamHandlers {
	onDelete: (data: ChatStreamEvents["delete"]) => void;
	onMessage: (data: ChatStreamEvents["message"]) => void;
	onPresence: (data: ChatStreamEvents["presence"]) => void;
	/** The stream could not replay what was missed: catch up another way. */
	onResync: () => void;
	onTyping: (data: ChatStreamEvents["typing"]) => void;
}

interface Options {
	channelId: string;
	/** False until the channel's first load is in (it gives `live`). */
	enabled: boolean;
	handlers: ChatStreamHandlers;
	/** Stream cursor from the channel's first load. */
	live: string | null;
}

/**
 * Listen to one channel's live stream. The browser reconnects by itself and
 * resumes from the last event it saw; after a few failed connects in a row
 * the status turns `fallback` (the caller polls instead) and the stream is
 * tried again a minute later.
 */
export function useChatStream({
	channelId,
	enabled,
	handlers,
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
		let failures = 0;
		let stopped = false;

		const on = <K extends keyof ChatStreamEvents>(
			es: EventSource,
			name: K,
			run: (data: ChatStreamEvents[K]) => void
		) => {
			es.addEventListener(name, (event) => {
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
			setStatus("connecting");
			const es = new EventSource(
				streamUrl(channelId, lastId.current ?? liveRef.current),
				{ withCredentials: true }
			);
			source = es;
			on(es, "ready", (data) => {
				failures = 0;
				setStatus("live");
				if (!data.resumed) {
					handlersRef.current.onResync();
				}
			});
			on(es, "reset", () => handlersRef.current.onResync());
			on(es, "message", (data) => handlersRef.current.onMessage(data));
			on(es, "delete", (data) => handlersRef.current.onDelete(data));
			on(es, "presence", (data) => handlersRef.current.onPresence(data));
			on(es, "typing", (data) => handlersRef.current.onTyping(data));
			es.addEventListener("error", () => {
				failures += 1;
				const next = afterFailure(failures);
				setStatus(next.status);
				// CLOSED: the browser gave up (an HTTP error such as 401 or 429).
				if (next.fallback || es.readyState === EventSource.CLOSED) {
					es.close();
					source = null;
					if (next.fallback) {
						retry = setTimeout(() => {
							failures = 0;
							connect();
						}, STREAM_RETRY_AFTER_FALLBACK_MS);
					} else {
						retry = setTimeout(connect, 3000);
					}
				}
			});
		};

		connect();
		return () => {
			stopped = true;
			clearTimeout(retry);
			source?.close();
		};
	}, [channelId, enabled]);

	return status;
}
