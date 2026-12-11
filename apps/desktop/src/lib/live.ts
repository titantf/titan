// The desktop's live stream (`GET /api/live`). Rust opens it (the webview's
// CSP allows only IPC and the session cookie stays in Rust, see
// src-tauri/src/live.rs) and passes the body over a channel; the shared
// client (`@hype/contracts/live-connection`) parses it, resumes and backs
// off. Hints refresh the queries of live-topics.ts, so the server list polls
// only as a fallback. Outside Tauri (browser mock) the stream stays paused.
import type {
	LiveStatus,
	LiveTransport,
	LiveTransportEnd,
} from "@hype/contracts/live-connection";
import {
	createLiveConnection,
	livePoll,
} from "@hype/contracts/live-connection";
import { createHintDispatcher } from "@hype/contracts/live-hints";
import type { QueryKey } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { Channel, invoke } from "@tauri-apps/api/core";
import { useEffect, useSyncExternalStore } from "react";

import { liveTargetKey, liveTopics } from "./live-topics";
import { isTauri, onEvent } from "./tauri";

/** Frames of the `live_stream` command's channel (`LiveFrame` in live.rs). */
type LiveFrame = { kind: "open" } | { kind: "text"; text: string };

let lastStreamId = 0;

/** Each connection is one `live_stream` call; closing it calls `live_close` with its id. */
const tauriTransport: LiveTransport = {
	open(lastEventId, handlers) {
		lastStreamId += 1;
		const id = lastStreamId;
		let closed = false;
		const onFrame = new Channel<LiveFrame>();
		onFrame.onmessage = (frame) => {
			if (closed) {
				return;
			}
			if (frame.kind === "open") {
				handlers.onOpen();
			} else {
				handlers.onText(frame.text);
			}
		};
		invoke<LiveTransportEnd>("live_stream", { id, lastEventId, onFrame })
			.catch((): LiveTransportEnd => ({ retryAfter: null, status: 0 }))
			.then((end) => {
				if (!closed) {
					handlers.onEnd(end);
				}
			});
		return () => {
			closed = true;
			invoke("live_close", { id }).catch(() => undefined);
		};
	},
};

/** Set while the UI is mounted: refreshes the query keys a hint names. */
let refresh: ((keys: QueryKey[]) => void) | null = null;

const hints = createHintDispatcher({
	apply: (keys) => refresh?.(keys),
	table: liveTopics,
	targetKey: liveTargetKey,
});

export const liveConnection = createLiveConnection({
	onHints: hints.hints,
	onResync: hints.all,
	transport: tauriTransport,
});

export const useLiveStatus = (): LiveStatus =>
	useSyncExternalStore(liveConnection.subscribe, liveConnection.getStatus);

/** `refetchInterval` of a live query: `base` while the stream is not open, the safety net while it is. */
export const useLivePoll = (base: number): number =>
	livePoll(base, useLiveStatus());

const followVisibility = () => {
	if (document.visibilityState === "hidden") {
		liveConnection.stop();
	} else {
		liveConnection.start();
	}
};

/**
 * Mount once at the app root: the stream runs while the window is shown,
 * pauses while it is hidden (tray), and reconnects on sign-in or sign-out so
 * the account's own hints follow the session.
 */
export function useLiveUpdates() {
	const client = useQueryClient();
	useEffect(() => {
		if (!isTauri()) {
			return;
		}
		refresh = (keys) => {
			for (const queryKey of keys) {
				client.invalidateQueries({ queryKey }).catch(() => undefined);
			}
		};
		followVisibility();
		document.addEventListener("visibilitychange", followVisibility);
		let disposed = false;
		let unlisten: (() => void) | undefined;
		onEvent("auth://changed", () => liveConnection.restart()).then((fn) => {
			if (disposed) {
				fn();
			} else {
				unlisten = fn;
			}
		});
		return () => {
			disposed = true;
			unlisten?.();
			document.removeEventListener("visibilitychange", followVisibility);
			liveConnection.stop();
			hints.dispose();
			refresh = null;
		};
	}, [client]);
}
