import { describe, expect, test } from "bun:test";

import type { LiveHint } from "./live";
import {
	createLiveConnection,
	LIVE_FAILURES_BEFORE_FALLBACK,
	LIVE_IDLE_TIMEOUT_MS,
	LIVE_NO_STREAM_RETRY_MS,
	LIVE_RETRY_MAX_MS,
	type LiveTransportHandlers,
	livePoll,
	liveRetryDelay,
	readHints,
} from "./live-connection";
import { createFakeTimers } from "./live-fake-timers";

interface Opened {
	closed: boolean;
	handlers: LiveTransportHandlers;
	lastEventId: string | null;
}

/** A transport that records every connect; the test drives each one. */
function setup() {
	const timers = createFakeTimers();
	const opened: Opened[] = [];
	const hints: LiveHint[][] = [];
	let resyncs = 0;
	const connection = createLiveConnection({
		now: timers.now,
		onHints: (list) => hints.push(list),
		onResync: () => {
			resyncs += 1;
		},
		random: () => 0.5,
		timers,
		transport: {
			open(lastEventId, handlers) {
				const entry: Opened = { closed: false, handlers, lastEventId };
				opened.push(entry);
				return () => {
					entry.closed = true;
				};
			},
		},
	});
	const last = () => {
		const entry = opened.at(-1);
		if (!entry) {
			throw new Error("nothing opened");
		}
		return entry;
	};
	/** Open the latest connection and send `ready`. */
	const ready = (resumed: boolean, id = "1", scopes = ["public"]) => {
		last().handlers.onOpen();
		last().handlers.onText(
			`id: ${id}\nevent: ready\ndata: {"live":"c","resumed":${resumed},"scopes":${JSON.stringify(scopes)}}\n\n`
		);
	};
	const fail = (status = 0, retryAfter: string | null = null) =>
		last().handlers.onEnd({ retryAfter, status });
	return {
		connection,
		fail,
		hints,
		last,
		opened,
		ready,
		resyncs: () => resyncs,
		timers,
	};
}

describe("live connection", () => {
	test("starts paused, opens on start, is open after ready", () => {
		const t = setup();
		expect(t.connection.getStatus()).toBe("paused");
		t.connection.start();
		expect(t.connection.getStatus()).toBe("connecting");
		expect(t.opened).toHaveLength(1);
		expect(t.last().lastEventId).toBeNull();
		t.ready(true);
		expect(t.connection.getStatus()).toBe("open");
		expect(t.resyncs()).toBe(0);
	});

	test("ready without resume and reset ask for a resync", () => {
		const t = setup();
		t.connection.start();
		t.ready(false);
		expect(t.resyncs()).toBe(1);
		t.last().handlers.onText("event: reset\ndata: {}\n\n");
		expect(t.resyncs()).toBe(2);
	});

	test("hints reach the caller, unknown topics and bad frames are dropped", () => {
		const t = setup();
		t.connection.start();
		t.ready(true);
		t.last().handlers.onText(
			'event: hints\ndata: {"hints":[{"topic":"servers","id":"s1"},{"topic":"nope"},{"topic":"lottery"}]}\n\n'
		);
		t.last().handlers.onText("event: hints\ndata: not json\n\n");
		expect(t.hints).toEqual([
			[{ id: "s1", topic: "servers" }, { topic: "lottery" }],
		]);
	});

	test("a drop reconnects with the last event id after a back-off", () => {
		const t = setup();
		t.connection.start();
		t.ready(true, "41");
		t.last().handlers.onText('id: 42\nevent: hints\ndata: {"hints":[]}\n\n');
		t.fail();
		expect(t.opened[0]?.closed).toBe(true);
		expect(t.connection.getStatus()).toBe("connecting");
		expect(t.opened).toHaveLength(1);
		t.timers.advance(liveRetryDelay(1, 1000, 0.5));
		expect(t.opened).toHaveLength(2);
		expect(t.last().lastEventId).toBe("42");
	});

	test("fallback after repeated failures, open again once a connect works", () => {
		const t = setup();
		t.connection.start();
		for (let i = 1; i <= LIVE_FAILURES_BEFORE_FALLBACK; i += 1) {
			t.fail(502);
			t.timers.advance(liveRetryDelay(i, 1000, 0.5));
		}
		expect(t.connection.getStatus()).toBe("fallback");
		// Retrying in fallback stays fallback until ready.
		expect(t.opened).toHaveLength(LIVE_FAILURES_BEFORE_FALLBACK + 1);
		expect(t.connection.getStatus()).toBe("fallback");
		t.ready(true);
		expect(t.connection.getStatus()).toBe("open");
	});

	test("a server without the stream is asked again only every few minutes", () => {
		const t = setup();
		t.connection.start();
		t.fail(404);
		expect(t.connection.getStatus()).toBe("fallback");
		t.timers.advance(LIVE_NO_STREAM_RETRY_MS - 1);
		expect(t.opened).toHaveLength(1);
		t.timers.advance(1);
		expect(t.opened).toHaveLength(2);
	});

	test("Retry-After stretches the back-off", () => {
		const t = setup();
		t.connection.start();
		t.fail(429, "30");
		t.timers.advance(29_999);
		expect(t.opened).toHaveLength(1);
		t.timers.advance(1);
		expect(t.opened).toHaveLength(2);
	});

	test("the server's retry field sets the back-off base", () => {
		const t = setup();
		t.connection.start();
		t.last().handlers.onText("retry: 5000\n\n");
		t.fail();
		t.timers.advance(4999);
		expect(t.opened).toHaveLength(1);
		t.timers.advance(1);
		expect(t.opened).toHaveLength(2);
	});

	test("silence longer than the idle timeout counts as a drop", () => {
		const t = setup();
		t.connection.start();
		t.ready(true);
		t.timers.advance(LIVE_IDLE_TIMEOUT_MS - 1);
		t.last().handlers.onText(": heartbeat\n\n");
		t.timers.advance(LIVE_IDLE_TIMEOUT_MS - 1);
		expect(t.opened[0]?.closed).toBe(false);
		t.timers.advance(1);
		expect(t.opened[0]?.closed).toBe(true);
		expect(t.connection.getStatus()).toBe("connecting");
	});

	test("a connect that is never answered is tried again", () => {
		const t = setup();
		t.connection.start();
		t.timers.advance(LIVE_IDLE_TIMEOUT_MS - 1);
		expect(t.opened[0]?.closed).toBe(false);
		t.timers.advance(1);
		expect(t.opened[0]?.closed).toBe(true);
		t.timers.advance(liveRetryDelay(1, 1000, 0.5));
		expect(t.opened).toHaveLength(2);
		t.ready(true);
		expect(t.connection.getStatus()).toBe("open");
	});

	test("stop closes and keeps the cursor; start resumes from it", () => {
		const t = setup();
		t.connection.start();
		t.ready(true, "7");
		t.connection.stop();
		expect(t.connection.getStatus()).toBe("paused");
		expect(t.opened[0]?.closed).toBe(true);
		// A late callback of the closed connection changes nothing.
		t.opened[0]?.handlers.onEnd({ retryAfter: null, status: 0 });
		expect(t.timers.pending).toBe(0);
		t.connection.start();
		expect(t.last().lastEventId).toBe("7");
	});

	test("restart reconnects at once (session change); no-op while paused", () => {
		const t = setup();
		t.connection.restart();
		expect(t.opened).toHaveLength(0);
		t.connection.start();
		t.ready(true, "3");
		t.connection.restart();
		expect(t.opened).toHaveLength(2);
		expect(t.opened[0]?.closed).toBe(true);
		expect(t.last().lastEventId).toBe("3");
	});

	test("other scopes ask for a resync even when resumed", () => {
		const t = setup();
		t.connection.start();
		t.ready(true, "1", ["public", "own"]);
		t.connection.restart();
		t.ready(true, "2", ["public", "own"]);
		expect(t.resyncs()).toBe(0);
		// The session was ended from another device.
		t.fail(200);
		t.timers.advance(liveRetryDelay(1, 1000, 0.5));
		t.ready(true, "3");
		expect(t.resyncs()).toBe(1);
		t.connection.restart();
		t.ready(true, "4");
		expect(t.resyncs()).toBe(1);
	});

	test("a transport that ends while opening retries later", () => {
		const timers = createFakeTimers();
		let opens = 0;
		const connection = createLiveConnection({
			onHints: () => undefined,
			onResync: () => undefined,
			random: () => 0.5,
			timers,
			transport: {
				open(_id, handlers) {
					opens += 1;
					handlers.onEnd({ retryAfter: null, status: 0 });
					return () => undefined;
				},
			},
		});
		connection.start();
		expect(opens).toBe(1);
		expect(connection.getStatus()).toBe("connecting");
		timers.advance(liveRetryDelay(1, 1000, 0.5));
		expect(opens).toBe(2);
	});

	test("subscribers hear status changes", () => {
		const t = setup();
		const seen: string[] = [];
		const off = t.connection.subscribe(() =>
			seen.push(t.connection.getStatus())
		);
		t.connection.start();
		t.ready(true);
		off();
		t.connection.stop();
		expect(seen).toEqual(["connecting", "open"]);
	});
});

describe("live helpers", () => {
	test("back-off doubles, is capped and jittered", () => {
		expect(liveRetryDelay(1, 1000, 0.5)).toBe(1000);
		expect(liveRetryDelay(2, 1000, 0.5)).toBe(2000);
		expect(liveRetryDelay(30, 1000, 0.5)).toBe(LIVE_RETRY_MAX_MS);
		expect(liveRetryDelay(1, 1000, 0)).toBe(800);
		expect(liveRetryDelay(1, 1000, 1)).toBe(1200);
	});

	test("livePoll keeps only the safety net while open", () => {
		expect(livePoll(30_000, "open")).toBe(5 * 60_000);
		expect(livePoll(30_000, "connecting")).toBe(30_000);
		expect(livePoll(30_000, "fallback")).toBe(30_000);
		expect(livePoll(30_000, "paused")).toBe(30_000);
	});

	test("readHints keeps well-formed hints only", () => {
		expect(readHints('{"hints":[{"topic":"events","id":""}]}')).toEqual([
			{ topic: "events" },
		]);
		expect(readHints('{"hints":"x"}')).toEqual([]);
		expect(readHints("null")).toEqual([]);
	});
});
