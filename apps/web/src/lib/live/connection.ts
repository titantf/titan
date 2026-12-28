/**
 * Owner of the live EventSource (`GET /api/live`) in the tab that leads (see
 * `client.ts`). The browser reconnects by itself and resumes with
 * `Last-Event-ID`; when it gives up (an HTTP error) the stream is reopened
 * with back-off, and after a few failed connects in a row the state turns
 * `fallback` (queries poll) and the stream is tried again about a minute
 * later. A connection can also die without the browser telling (the device
 * slept, the network changed): the server is heard every few seconds, so a
 * silent stream is replaced. Platform objects come in as dependencies, so
 * tests use fakes.
 */
import {
	LIVE_HEARTBEAT_MS,
	type LiveHint,
	type LiveScope,
} from "@hype/contracts/live";

import type { LiveState } from "@/lib/live/status-store";
import {
	fallsBack,
	liveStreamUrl,
	parseHints,
	parseReady,
	retryDelay,
	streamAge,
} from "./stream-protocol";

/** The part of `EventSource` the stream uses. */
export interface EventSourceLike {
	addEventListener: (type: string, listener: (event: Event) => void) => void;
	close: () => void;
	readonly readyState: number;
}

/** Value of `EventSource.CLOSED` (the browser will not reconnect by itself). */
const CLOSED = 2;
/** Value of `EventSource.OPEN`. */
const OPEN = 1;

/** Silent for this long: three pings did not arrive, the connection is dead. */
export const LIVE_SILENT_MS = 3 * LIVE_HEARTBEAT_MS;

/** Timers and randomness (injected so tests control time). */
export interface LiveClock {
	clearTimeout: (id: ReturnType<typeof setTimeout> | undefined) => void;
	/** The time in ms. It goes on while the device sleeps. */
	now: () => number;
	random: () => number;
	setTimeout: (run: () => void, ms: number) => ReturnType<typeof setTimeout>;
}

/** What the stream reports. */
export interface LiveStreamSink {
	hints: (hints: LiveHint[]) => void;
	/** Hints may have been missed: refresh every live query. */
	resync: () => void;
	/**
	 * The page's first stream is open, and every change since the page began to
	 * load comes as a hint: only data older than the page may be out of date.
	 */
	started: () => void;
	state: (state: LiveState) => void;
}

export interface LiveConnectionOptions {
	clock: LiveClock;
	/** Last event id seen by the tab that held the stream before, if any. */
	cursor: string | null;
	open: (url: string) => EventSourceLike;
	/** How long ago this page began to load (ms). */
	pageAge?: () => number;
	sink: LiveStreamSink;
}

export interface LiveConnection {
	/** Replace the stream if it has been silent for too long. */
	checkSilence: () => void;
	close: () => void;
	/** The current state (what the sink was last told). */
	current: () => LiveState;
	/** Last event id seen (the resume point). */
	cursor: () => string | null;
	/**
	 * Reopen at once (the session changed: the server must see the new cookie;
	 * or the network is back).
	 */
	reconnect: () => void;
}

const sameScopes = (a: readonly LiveScope[], b: readonly LiveScope[]) =>
	a.length === b.length && a.every((scope) => b.includes(scope));

/** A first connect that took longer than this does not count as exact. */
const MAX_FIRST_CONNECT_MS = 2000;

const dataOf = (event: Event): unknown => (event as MessageEvent).data;

export function openLiveConnection({
	clock,
	cursor: initialCursor,
	open,
	pageAge,
	sink,
}: LiveConnectionOptions): LiveConnection {
	let cursor = initialCursor;
	let source: EventSourceLike | null = null;
	let retry: ReturnType<typeof setTimeout> | undefined;
	let failures = 0;
	let stopped = false;
	let state: LiveState = { scopes: [], status: "connecting" };
	/** Scopes of the last `ready` (a change means other data is visible now). */
	let readyScopes: readonly LiveScope[] | null = null;
	/** The page may still tell its age: this is its first try to connect. */
	let first = true;
	/** The age this page told with the stream it is opening. */
	let sentAge: number | null = null;
	/** The browser may be telling it again by itself, when it is no longer true. */
	let toldAge = false;
	/** When this stream was opened or last gave a sign of life. */
	let heardAt = clock.now();
	/** This server sends pings (one from before them is silent while it works). */
	let pings = false;

	const report = (next: LiveState) => {
		state = next;
		sink.state(next);
	};

	const remember = (event: Event) => {
		heardAt = clock.now();
		const id = (event as MessageEvent).lastEventId;
		if (id) {
			cursor = id;
		}
	};

	const stopSource = () => {
		clock.clearTimeout(retry);
		retry = undefined;
		source?.close();
		source = null;
	};

	const onReady = (event: Event) => {
		const data = parseReady(dataOf(event));
		if (!data) {
			return;
		}
		cursor = (event as MessageEvent).lastEventId || data.live;
		failures = 0;
		const scopesChanged =
			readyScopes !== null && !sameScopes(readyScopes, data.scopes);
		readyScopes = data.scopes;
		report({ scopes: data.scopes, status: "open" });
		// The age was right when it was sent. It is still good enough when the
		// way to the server was shorter than the time before the page's own
		// first requests.
		const exact =
			pageAge !== undefined &&
			sentAge !== null &&
			pageAge() - sentAge <= Math.min(sentAge, MAX_FIRST_CONNECT_MS);
		const late = toldAge && !exact;
		sentAge = null;
		toldAge = false;
		if (data.resumed && exact) {
			sink.started();
		} else if (!data.resumed || late || scopesChanged) {
			sink.resync();
		}
	};

	const onError = (es: EventSourceLike) => {
		heardAt = clock.now();
		sentAge = null;
		failures += 1;
		const fallback = fallsBack(failures);
		report({
			scopes: state.scopes,
			status: fallback ? "fallback" : "connecting",
		});
		// The browser retries a dropped connection by itself (resuming with
		// Last-Event-ID) unless it gave up (CLOSED) or we fall back now.
		if (fallback || es.readyState === CLOSED) {
			stopSource();
			retry = clock.setTimeout(connect, retryDelay(failures, clock.random()));
		}
	};

	function connect() {
		if (stopped) {
			return;
		}
		retry = undefined;
		// A retry from the fallback stays `fallback` until it is back, so the
		// status does not flicker once a minute.
		if (state.status !== "fallback") {
			report({ scopes: state.scopes, status: "connecting" });
		}
		openSource();
	}

	function openSource() {
		sentAge = first && !cursor && pageAge ? streamAge(pageAge()) : null;
		toldAge = sentAge !== null;
		first = false;
		const es = open(liveStreamUrl(cursor, sentAge));
		source = es;
		heardAt = clock.now();
		es.addEventListener("ping", (event) => {
			pings = true;
			remember(event);
		});
		es.addEventListener("ready", (event) => {
			remember(event);
			onReady(event);
		});
		es.addEventListener("hints", (event) => {
			remember(event);
			const hints = parseHints(dataOf(event));
			if (hints && hints.length > 0) {
				sink.hints(hints);
			}
		});
		es.addEventListener("reset", (event) => {
			remember(event);
			sink.resync();
		});
		es.addEventListener("error", () => {
			if (source === es) {
				onError(es);
			}
		});
	}

	connect();
	return {
		checkSilence() {
			// Without a source a retry is on its way. The difference counts in both
			// directions: the device's clock may have been set back.
			if (!source || Math.abs(clock.now() - heardAt) < LIVE_SILENT_MS) {
				return;
			}
			if (source.readyState === OPEN && !pings) {
				return;
			}
			stopSource();
			failures += 1;
			if (fallsBack(failures)) {
				report({ scopes: state.scopes, status: "fallback" });
			}
			connect();
		},
		close() {
			stopped = true;
			stopSource();
		},
		current: () => state,
		cursor: () => cursor,
		reconnect() {
			if (stopped) {
				return;
			}
			stopSource();
			failures = 0;
			report({ scopes: state.scopes, status: "connecting" });
			openSource();
		},
	};
}
