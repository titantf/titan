// One live stream, without a socket: heartbeat, maximum lifetime, a client
// that does not read (back-pressure) and clean-up.
import { afterEach, describe, expect, test } from "bun:test";

import { ANONYMOUS_VIEWER, type LiveViewer } from "./audience";
import { openLiveConnection } from "./connection";
import { LiveHub } from "./hub";
import {
	closeLiveConnections,
	connectLive as connect,
	framesOf,
	oid,
	sleep,
	trackLiveConnection,
	until,
} from "./test-helpers";

/** A `ping` with a sealed cursor (./cursor.ts). */
const PING_WITH_SEALED_ID =
	/\nevent: ping\nid: [A-Za-z0-9_-]{22}\ndata: \{\}\n\n/;

afterEach(closeLiveConnections);

const ALICE = oid(0xa1);
const alice: LiveViewer = { admin: false, userId: ALICE };

describe("heartbeat and lifetime", () => {
	test("a ping the page can hear keeps the stream open and moves the cursor", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, ANONYMOUS_VIEWER, { heartbeatMs: 20 });
		const before = sink.lastEventId();
		// A hint this viewer does not receive still moves the hub on.
		hub.hint({ topic: "me", users: [ALICE] });
		await until(() => framesOf(sink, "ping").length > 0);
		expect(framesOf(sink, "hints")).toEqual([]);
		expect(hub.parse(before)).toBe(hub.head() - 1);
		expect(hub.parse(sink.lastEventId())).toBe(hub.head());
		// The id says nothing a signed-out client can read (./cursor.ts).
		expect(sink.text()).toMatch(PING_WITH_SEALED_ID);
	});

	test("the stream ends at its maximum age", async () => {
		const hub = new LiveHub();
		const { connection } = connect(hub, alice, { maxAgeMs: 30 });
		expect(await connection.closed).toBe("max-age");
		expect(hub.listenerCount()).toBe(0);
	});
});

describe("a client that does not read", () => {
	test("one write waits, changes collapse into a bounded set, and the stream is ended", async () => {
		const hub = new LiveHub();
		let writes = 0;
		let stuck = false;
		const never = new Promise<void>(() => undefined);
		const connection = openLiveConnection({
			coalesceMs: 5,
			gapOf: () => 5,
			heartbeatMs: 10,
			hub,
			// The client stops reading at the first change. A heartbeat may come
			// before it, and that one still goes through.
			sink: {
				write: (text) => {
					writes += 1;
					stuck ||= text.includes("event: hints\n");
					return stuck ? never : Promise.resolve();
				},
			},
			// Far longer than the 5000 changes and the wait below take, also on a
			// slow runner: ended before the checks, the stream has nothing pending.
			stallMs: 1000,
			viewer: ANONYMOUS_VIEWER,
		});
		trackLiveConnection(connection);
		hub.hint({ topic: "safe" });
		await until(() => stuck);
		const written = writes;
		// 5000 changes while the write is stuck: nothing is queued behind it.
		for (let i = 0; i < 5000; i += 1) {
			hub.hint({ id: String(i), topic: i % 2 ? "coinflips" : "giveaways" });
			hub.hint({ topic: "jackpot" });
		}
		// Before any wait: on a slow machine the stall limit may pass during it.
		expect(connection.stats()).toEqual({ pendingTopics: 3, writing: true });
		await sleep(60);
		expect(writes).toBe(written);
		expect(await connection.closed).toBe("stalled");
		expect(writes).toBe(written);
		expect(connection.stats().pendingTopics).toBe(0);
		expect(hub.listenerCount()).toBe(0);
	});

	test("a write that fails ends the stream", async () => {
		const hub = new LiveHub();
		const connection = openLiveConnection({
			hub,
			sink: { write: () => Promise.reject(new Error("socket closed")) },
			viewer: ANONYMOUS_VIEWER,
		});
		expect(await connection.closed).toBe("write-error");
		expect(hub.listenerCount()).toBe(0);
	});

	test("a sink that throws ends the stream too", async () => {
		const hub = new LiveHub();
		const connection = openLiveConnection({
			hub,
			sink: {
				write: () => {
					throw new Error("closed");
				},
			},
			viewer: ANONYMOUS_VIEWER,
		});
		expect(await connection.closed).toBe("write-error");
	});
});

describe("clean-up", () => {
	test("closing releases the hub listener and every timer, once", async () => {
		const hub = new LiveHub();
		const streams = Array.from({ length: 50 }, () =>
			connect(hub, alice, { heartbeatMs: 10 })
		);
		expect(hub.listenerCount()).toBe(50);
		hub.hint({ topic: "safe" });
		for (const { connection } of streams) {
			connection.close("client");
			connection.close("shutdown");
		}
		expect(hub.listenerCount()).toBe(0);
		for (const { connection } of streams) {
			// biome-ignore lint/performance/noAwaitInLoops: already settled
			expect(await connection.closed).toBe("client");
		}
		const written = streams.map(({ sink }) => sink.writes());
		hub.hint({ topic: "safe" });
		await sleep(60);
		// No heartbeat, no hint and no flush after the close.
		expect(streams.map(({ sink }) => sink.writes())).toEqual(written);
	});
});
