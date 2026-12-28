/**
 * The live layer of one tab. With Web Locks and BroadcastChannel the
 * browser holds ONE stream: the leading tab opens it and relays what it
 * reports; the others follow the relay and take over (resuming from the
 * last cursor) when the leader closes, or when it does not answer a tab that
 * is on screen (the browser put the leader to sleep). Without them every tab
 * opens its own stream; without EventSource the tab stays on polling
 * (`fallback`).
 * React-free: `LiveProvider` passes the browser's objects, tests pass fakes.
 */
import {
	type EventSourceLike,
	LIVE_SILENT_MS,
	type LiveClock,
	type LiveConnection,
	type LiveStreamSink,
	openLiveConnection,
} from "./connection";
import { type Election, electLeader, type LockManagerLike } from "./leader";
import {
	type LiveRelayMessage,
	type RelayChannel,
	readRelayMessage,
} from "./relay";

export interface LiveClientOptions {
	/** Null when this tab is alone (no BroadcastChannel). */
	channel: RelayChannel | null;
	clock: LiveClock;
	/** Whether this tab is in the background now. */
	hidden?: () => boolean;
	/** Null when this browser has no Web Locks. */
	locks: LockManagerLike | null;
	/** Opens the stream; null when this browser has no EventSource. */
	openStream: ((url: string) => EventSourceLike) | null;
	/** How long ago this page began to load (ms). */
	pageAge?: () => number;
	sink: LiveStreamSink;
}

export interface LiveClient {
	/** The network is back. */
	online: () => void;
	/** This tab's viewer (user id, null when signed out), on load and on change. */
	setViewer: (viewer: string | null) => void;
	/** This tab is on screen again. */
	shown: () => void;
	stop: () => void;
}

/** How often a tab looks whether its live updates still arrive. */
const CHECK_MS = 5000;
/** A leading tab that needs longer to answer is asleep. */
const ANSWER_MS = 5000;

/** A viewer not reported yet. */
const UNKNOWN = Symbol("unknown viewer");
type Viewer = string | null | typeof UNKNOWN;

export function startLiveClient({
	channel,
	clock,
	hidden,
	locks,
	openStream,
	pageAge,
	sink,
}: LiveClientOptions): LiveClient {
	if (!openStream) {
		sink.state({ scopes: [], status: "fallback" });
		const nothing = () => undefined;
		return {
			online: nothing,
			setViewer: nothing,
			shown: nothing,
			stop: nothing,
		};
	}
	const open = openStream;
	// Leader election only helps when the leader can relay to the others.
	const relay = locks && channel ? channel : null;
	let cursor: string | null = null;
	let connection: LiveConnection | null = null;
	let viewer: Viewer = UNKNOWN;
	/** The viewer the leader's stream was opened for. */
	let streamViewer: Viewer = UNKNOWN;
	let stopped = false;
	let check: ReturnType<typeof setTimeout> | undefined;
	/** Follower: when the leading tab was last heard. */
	let heardAt = clock.now();
	/** Follower: when it asked the leading tab, while no answer has come. */
	let askedAt: number | null = null;

	const post = (message: LiveRelayMessage) => relay?.postMessage(message);
	const cursorNow = () => connection?.cursor() ?? cursor;
	/** Follower: ask the leading tab for its state. */
	const ask = () => {
		askedAt = clock.now();
		post({ kind: "ask" });
	};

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
			if (!stopped) {
				// Another tab took over while this one was asleep: what that tab
				// passed on meanwhile did not count here.
				sink.resync();
				ask();
			}
		};
	};

	const onMessage = (event: MessageEvent) => {
		const message = readRelayMessage(event.data);
		if (!message) {
			return;
		}
		if (connection) {
			if (message.kind === "ask") {
				connection.checkSilence();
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
		if (message.kind !== "ask" && message.kind !== "viewer") {
			heardAt = clock.now();
			askedAt = null;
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

	let election: Election | null = null;
	let resign: () => void;
	if (relay && locks) {
		relay.addEventListener("message", onMessage);
		election = electLeader(locks, lead);
		resign = election.leave;
		ask();
	} else {
		resign = lead();
	}

	/** Follower: is the leading tab still there? Only a tab on screen asks. */
	const checkLeader = () => {
		if (hidden?.()) {
			askedAt = null;
			return;
		}
		const now = clock.now();
		if (askedAt === null) {
			if (Math.abs(now - heardAt) >= LIVE_SILENT_MS) {
				ask();
			}
		} else if (Math.abs(now - askedAt) >= ANSWER_MS) {
			askedAt = null;
			election?.take();
		}
	};

	const look = () => {
		clock.clearTimeout(check);
		check = clock.setTimeout(look, CHECK_MS);
		if (connection) {
			connection.checkSilence();
		} else {
			checkLeader();
		}
	};
	check = clock.setTimeout(look, CHECK_MS);

	return {
		online() {
			connection?.reconnect();
		},
		setViewer(next) {
			viewer = next;
			if (connection) {
				viewerSeen(next);
			} else {
				post({ kind: "viewer", viewer: next });
			}
		},
		shown() {
			if (!connection) {
				ask();
			}
			look();
		},
		stop() {
			stopped = true;
			clock.clearTimeout(check);
			resign();
			channel?.close();
		},
	};
}
