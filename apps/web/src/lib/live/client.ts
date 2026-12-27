/**
 * The live layer of one tab. With Web Locks and BroadcastChannel the
 * browser holds ONE stream: the leading tab opens it and relays what it
 * reports; the others follow the relay and take over (resuming from the
 * last cursor) when the leader closes. Without them every tab opens its own
 * stream; without EventSource the tab stays on polling (`fallback`).
 * React-free: `LiveProvider` passes the browser's objects, tests pass fakes.
 */
import {
	type EventSourceLike,
	type LiveClock,
	type LiveConnection,
	type LiveStreamSink,
	openLiveConnection,
} from "./connection";
import { electLeader, type LockManagerLike } from "./leader";
import {
	type LiveRelayMessage,
	type RelayChannel,
	readRelayMessage,
} from "./relay";

export interface LiveClientOptions {
	/** Null when this tab is alone (no BroadcastChannel). */
	channel: RelayChannel | null;
	clock: LiveClock;
	/** Null when this browser has no Web Locks. */
	locks: LockManagerLike | null;
	/** Opens the stream; null when this browser has no EventSource. */
	openStream: ((url: string) => EventSourceLike) | null;
	/** How long ago this page began to load (ms). */
	pageAge?: () => number;
	sink: LiveStreamSink;
}

export interface LiveClient {
	/** This tab's viewer (user id, null when signed out), on load and on change. */
	setViewer: (viewer: string | null) => void;
	stop: () => void;
}

/** A viewer not reported yet. */
const UNKNOWN = Symbol("unknown viewer");
type Viewer = string | null | typeof UNKNOWN;

export function startLiveClient({
	channel,
	clock,
	locks,
	openStream,
	pageAge,
	sink,
}: LiveClientOptions): LiveClient {
	if (!openStream) {
		sink.state({ scopes: [], status: "fallback" });
		return { setViewer: () => undefined, stop: () => undefined };
	}
	const open = openStream;
	// Leader election only helps when the leader can relay to the others.
	const relay = locks && channel ? channel : null;
	let cursor: string | null = null;
	let connection: LiveConnection | null = null;
	let viewer: Viewer = UNKNOWN;
	/** The viewer the leader's stream was opened for. */
	let streamViewer: Viewer = UNKNOWN;

	const post = (message: LiveRelayMessage) => relay?.postMessage(message);
	const cursorNow = () => connection?.cursor() ?? cursor;

	const leaderSink: LiveStreamSink = {
		hints(hints) {
			sink.hints(hints);
			post({ cursor: cursorNow(), hints, kind: "hints" });
		},
		resync() {
			sink.resync();
			post({ cursor: cursorNow(), kind: "resync" });
		},
		started() {
			sink.started();
			// The other tabs are older than this page.
			post({ cursor: cursorNow(), kind: "resync" });
		},
		state(state) {
			sink.state(state);
			post({ cursor: cursorNow(), kind: "state", state });
		},
	};

	/** Leader: a tab reported its viewer; reopen if the session changed. */
	const viewerSeen = (next: string | null) => {
		if (!connection) {
			return;
		}
		if (streamViewer === UNKNOWN) {
			streamViewer = next;
			return;
		}
		if (streamViewer !== next) {
			streamViewer = next;
			connection.reconnect();
		}
	};

	const lead = () => {
		streamViewer = viewer;
		connection = openLiveConnection({
			clock,
			cursor,
			open,
			pageAge,
			sink: leaderSink,
		});
		return () => {
			cursor = cursorNow();
			connection?.close();
			connection = null;
		};
	};

	const onMessage = (event: MessageEvent) => {
		const message = readRelayMessage(event.data);
		if (!message) {
			return;
		}
		if (connection) {
			if (message.kind === "ask") {
				post({
					cursor: cursorNow(),
					kind: "state",
					state: connection.current(),
				});
			} else if (message.kind === "viewer") {
				viewerSeen(message.viewer);
			}
			return;
		}
		switch (message.kind) {
			case "state":
				({ cursor } = message);
				sink.state(message.state);
				break;
			case "hints":
				({ cursor } = message);
				sink.hints(message.hints);
				break;
			case "resync":
				({ cursor } = message);
				sink.resync();
				break;
			default:
				break;
		}
	};

	let resign: () => void;
	if (relay && locks) {
		relay.addEventListener("message", onMessage);
		resign = electLeader(locks, lead);
		post({ kind: "ask" });
	} else {
		resign = lead();
	}

	return {
		setViewer(next) {
			viewer = next;
			if (connection) {
				viewerSeen(next);
			} else {
				post({ kind: "viewer", viewer: next });
			}
		},
		stop() {
			resign();
			channel?.close();
		},
	};
}
