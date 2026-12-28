// One live stream, without a socket: the first frame, who receives what,
// coalescing and pacing, resume and reset. Heartbeat, lifetime, a client that
// does not read and clean-up: connection-limits.test.ts.
import { afterEach, describe, expect, test } from "bun:test";
import type { LiveTopic } from "@hype/contracts/live";

import { ANONYMOUS_VIEWER, type LiveViewer } from "./audience";
import { LIVE_MAX_IDS_PER_TOPIC, type LiveConnection } from "./connection";
import { LiveHub } from "./hub";
import {
	closeLiveConnections,
	connectLive as connect,
	framesOf,
	hintsOf,
	oid,
	type RecordingSink,
	sleep,
	until,
} from "./test-helpers";

afterEach(closeLiveConnections);

const ALICE = oid(0xa1);
const BOB = oid(0xb0);
const alice: LiveViewer = { admin: false, userId: ALICE };
const bob: LiveViewer = { admin: false, userId: BOB };
const staff: LiveViewer = { admin: true, userId: oid(0xad) };

/** What every cursor looks like: nothing of the position it holds. */
const CURSOR_SHAPE = /^[A-Za-z0-9_-]{22}$/;
/** The first lines of a stream. */
const STARTS_WITH_RETRY = /^retry: \d{4}\nevent: ready\n/;

const readyOf = (sink: RecordingSink) =>
	sink.frames()[0] as {
		data: { live: string; resumed: boolean; scopes: string[] };
		event: string;
		id: string;
	};

describe("the first frame", () => {
	test("is `ready` with the cursor, the scopes and the reconnect delay", () => {
		const hub = new LiveHub();
		hub.hint({ topic: "jackpot" });
		const { sink } = connect(hub, ANONYMOUS_VIEWER);
		expect(sink.text()).toMatch(STARTS_WITH_RETRY);
		const ready = readyOf(sink);
		expect(ready.event).toBe("ready");
		expect(ready.data).toEqual({
			live: expect.stringMatching(CURSOR_SHAPE),
			resumed: false,
			scopes: ["public"],
		});
		// Both name the position of now, each in its own sealed string.
		expect(hub.parse(ready.data.live)).toBe(hub.head());
		expect(hub.parse(ready.id)).toBe(hub.head());
		expect(ready.id).not.toBe(ready.data.live);
	});

	test("streams that end together are not told to return together", () => {
		const hub = new LiveHub();
		const waits = Array.from(
			{ length: 50 },
			() => connect(hub, ANONYMOUS_VIEWER).sink.text().split("\n")[0]
		);
		expect(new Set(waits).size).toBeGreaterThan(10);
	});

	test("scopes follow the viewer", () => {
		const hub = new LiveHub();
		expect(readyOf(connect(hub, alice).sink).data.scopes).toEqual([
			"public",
			"own",
		]);
		expect(readyOf(connect(hub, staff).sink).data.scopes).toEqual([
			"public",
			"own",
			"admin",
		]);
		// The admin flag means nothing without a user.
		expect(
			readyOf(connect(hub, { admin: true, userId: null }).sink).data.scopes
		).toEqual(["public"]);
	});
});

describe("audiences", () => {
	test("a signed-out stream gets public hints only", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, ANONYMOUS_VIEWER);
		hub.hint({ topic: "me", users: [ALICE] });
		hub.hint({ everyone: true, topic: "challenges" });
		hub.hint({ topic: "admin-orders" });
		hub.hint({ id: "7", topic: "coinflips" });
		await until(() => hintsOf(sink).length > 0);
		await sleep(40);
		expect(hintsOf(sink)).toEqual([{ id: "7", topic: "coinflips" }]);
	});

	test("a signed-in stream gets its own user's hints and nobody else's", async () => {
		const hub = new LiveHub();
		const a = connect(hub, alice);
		const b = connect(hub, bob);
		hub.hint({ topic: "me", users: [ALICE] });
		hub.hint({ topic: "orders", users: [BOB] });
		hub.hint({ topic: "trades", users: [ALICE, BOB] });
		hub.hint({ topic: "admin-rcon" });
		hub.hint({ everyone: true, topic: "challenges" });
		await until(
			() => hintsOf(a.sink).length >= 3 && hintsOf(b.sink).length >= 3
		);
		await sleep(40);
		const topics = (sink: RecordingSink) =>
			hintsOf(sink)
				.map((hint) => hint.topic)
				.sort();
		expect(topics(a.sink)).toEqual(["challenges", "me", "trades"]);
		expect(topics(b.sink)).toEqual(["challenges", "orders", "trades"]);
	});

	test("admin hints reach admins only", async () => {
		const hub = new LiveHub();
		const admin = connect(hub, staff);
		const user = connect(hub, alice);
		const anon = connect(hub, ANONYMOUS_VIEWER);
		hub.hint({ id: oid(5), topic: "admin-game-sync" });
		hub.hint({ topic: "safe" });
		await until(() => hintsOf(admin.sink).length >= 2);
		await until(() => hintsOf(user.sink).length >= 1);
		await until(() => hintsOf(anon.sink).length >= 1);
		await sleep(40);
		expect(hintsOf(admin.sink)).toEqual([
			{ id: oid(5), topic: "admin-game-sync" },
			{ topic: "safe" },
		]);
		expect(hintsOf(user.sink)).toEqual([{ topic: "safe" }]);
		expect(hintsOf(anon.sink)).toEqual([{ topic: "safe" }]);
	});

	test("an admin does not get another user's own hints", async () => {
		const hub = new LiveHub();
		const admin = connect(hub, staff);
		hub.hint({ topic: "key-order", users: [ALICE] });
		hub.hint({ topic: "lottery" });
		await until(() => hintsOf(admin.sink).length >= 1);
		await sleep(40);
		expect(hintsOf(admin.sink)).toEqual([{ topic: "lottery" }]);
	});
});

describe("frames are hints, never data", () => {
	test("every frame holds only topics, ids, cursors and scopes", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, staff);
		hub.hint({ id: "12", topic: "coinflips" });
		hub.hint({ topic: "me", users: [staff.userId] });
		hub.hint({ topic: "admin-orders" });
		await until(() => hintsOf(sink).length === 3);
		hub.reset();
		await until(() => framesOf(sink, "reset").length === 1);
		hub.hint({ id: oid(9), topic: "servers" });
		await until(() => hintsOf(sink).length === 4);
		for (const frame of sink.frames()) {
			if (frame.event === "ready") {
				expect(Object.keys(frame.data as object).sort()).toEqual([
					"live",
					"resumed",
					"scopes",
				]);
			} else if (frame.event === "reset") {
				expect(Object.keys(frame.data as object)).toEqual(["live"]);
			} else {
				expect(frame.event).toBe("hints");
				expect(Object.keys(frame.data as object)).toEqual(["hints"]);
				for (const hint of (frame.data as { hints: object[] }).hints) {
					expect(
						Object.keys(hint).every((key) => key === "topic" || key === "id")
					).toBe(true);
				}
			}
		}
		// No user id, in any form, is ever written to the stream.
		expect(sink.text()).not.toContain(String(staff.userId));
	});
});

describe("coalescing and pacing", () => {
	test("a burst on one topic is one frame with one hint", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, ANONYMOUS_VIEWER);
		for (let i = 0; i < 50; i += 1) {
			hub.hint({ topic: "jackpot" });
		}
		await until(() => framesOf(sink, "hints").length === 1);
		await sleep(40);
		expect(hintsOf(sink)).toEqual([{ topic: "jackpot" }]);
	});

	test("ids of one topic are collected, and too many become the topic", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, ANONYMOUS_VIEWER);
		hub.hint({ id: "1", topic: "coinflips" });
		hub.hint({ id: "2", topic: "coinflips" });
		hub.hint({ id: "1", topic: "coinflips" });
		await until(() => framesOf(sink, "hints").length === 1);
		expect(hintsOf(sink)).toEqual([
			{ id: "1", topic: "coinflips" },
			{ id: "2", topic: "coinflips" },
		]);
		for (let i = 0; i <= LIVE_MAX_IDS_PER_TOPIC; i += 1) {
			hub.hint({ id: String(100 + i), topic: "coinflips" });
		}
		await until(() => framesOf(sink, "hints").length === 2);
		expect(framesOf(sink, "hints")[1]?.data).toEqual({
			hints: [{ topic: "coinflips" }],
		});
	});

	test("a hint for the whole topic replaces pending ids", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, ANONYMOUS_VIEWER);
		hub.hint({ id: "1", topic: "giveaways" });
		hub.hint({ topic: "giveaways" });
		hub.hint({ id: "2", topic: "giveaways" });
		await until(() => framesOf(sink, "hints").length === 1);
		expect(hintsOf(sink)).toEqual([{ topic: "giveaways" }]);
	});

	test("a topic is sent at most once per gap, and what changed meanwhile still arrives", async () => {
		const hub = new LiveHub();
		const gaps: Partial<Record<LiveTopic, number>> = { servers: 150 };
		const { sink } = connect(hub, ANONYMOUS_VIEWER, {
			gapOf: (topic) => gaps[topic] ?? 10,
		});
		hub.hint({ topic: "servers" });
		await until(() => framesOf(sink, "hints").length === 1);
		// 20 more changes within the gap, and a different topic.
		for (let i = 0; i < 20; i += 1) {
			hub.hint({ id: oid(i % 3), topic: "servers" });
		}
		hub.hint({ topic: "safe" });
		await until(() => framesOf(sink, "hints").length === 2);
		// The other topic is not held back by the paced one.
		expect(framesOf(sink, "hints")[1]?.data).toEqual({
			hints: [{ topic: "safe" }],
		});
		await until(() => framesOf(sink, "hints").length === 3);
		expect(framesOf(sink, "hints")[2]?.data).toEqual({
			hints: [0, 1, 2].map((i) => ({ id: oid(i), topic: "servers" })),
		});
		// Frame times, `ready` first: the second `servers` frame waited its gap.
		// The gap runs from the send; a busy machine stamps the first frame some ms
		// later, so the bound is far above the 10 ms default, not exactly the 150.
		const [, firstServers, , secondServers] = sink.frameTimes();
		expect((secondServers ?? 0) - (firstServers ?? 0)).toBeGreaterThanOrEqual(
			100
		);
		await sleep(200);
		expect(framesOf(sink, "hints").length).toBe(3);
	});
});

describe("resume", () => {
	test("a cursor of this process is replayed, filtered by who the viewer is now", async () => {
		const hub = new LiveHub();
		const cursor = hub.cursor();
		hub.hint({ id: "3", topic: "coinflips" });
		hub.hint({ topic: "me", users: [ALICE] });
		hub.hint({ topic: "admin-rcon" });
		hub.hint({ topic: "orders", users: [BOB] });

		const again = connect(hub, alice, { resumeFrom: cursor });
		expect(readyOf(again.sink).data.resumed).toBe(true);
		// `ready` carries the cursor the replay starts from, not the head.
		expect(hub.parse(readyOf(again.sink).id)).toBe(hub.parse(cursor));
		await until(() => framesOf(again.sink, "hints").length === 1);
		expect(hintsOf(again.sink)).toEqual([
			{ id: "3", topic: "coinflips" },
			{ topic: "me" },
		]);
		expect(hub.parse(again.sink.lastEventId())).toBe(hub.head());

		// The same cursor after sign-out: no own and no admin hints.
		const signedOut = connect(hub, ANONYMOUS_VIEWER, { resumeFrom: cursor });
		expect(readyOf(signedOut.sink).data).toEqual({
			live: expect.stringMatching(CURSOR_SHAPE),
			resumed: true,
			scopes: ["public"],
		});
		expect(hub.parse(readyOf(signedOut.sink).data.live)).toBe(hub.head());
		await until(() => framesOf(signedOut.sink, "hints").length === 1);
		await sleep(40);
		expect(hintsOf(signedOut.sink)).toEqual([{ id: "3", topic: "coinflips" }]);
	});

	test("nothing missed: resumed, no replay frame", async () => {
		const hub = new LiveHub();
		hub.hint({ topic: "safe" });
		const { sink } = connect(hub, ANONYMOUS_VIEWER, {
			resumeFrom: hub.cursor(),
		});
		expect(readyOf(sink).data.resumed).toBe(true);
		await sleep(40);
		expect(sink.frames().length).toBe(1);
	});

	test("a page without a cursor continues from when it began to load", async () => {
		let now = 0;
		const hub = new LiveHub(10, () => now);
		hub.heard();
		now = 1000;
		hub.hint({ id: "1", topic: "coinflips" });
		now = 2000;
		hub.hint({ id: "2", topic: "coinflips" });
		now = 3000;
		const page = connect(hub, ANONYMOUS_VIEWER, { pageAgeMs: 1500 });
		expect(readyOf(page.sink).data.resumed).toBe(true);
		await until(() => framesOf(page.sink, "hints").length === 1);
		expect(hintsOf(page.sink)).toEqual([{ id: "2", topic: "coinflips" }]);

		// Older than the hub, a cursor that cannot be replayed, or a reset since:
		// the page reads again.
		const older = connect(hub, ANONYMOUS_VIEWER, { pageAgeMs: 3001 });
		expect(readyOf(older.sink).data.resumed).toBe(false);
		const lost = connect(hub, ANONYMOUS_VIEWER, {
			pageAgeMs: 1500,
			resumeFrom: "garbage",
		});
		expect(readyOf(lost.sink).data.resumed).toBe(false);
		hub.reset();
		const reset = connect(hub, ANONYMOUS_VIEWER, { pageAgeMs: 1500 });
		expect(readyOf(reset.sink).data.resumed).toBe(false);
	});

	test("a cursor that cannot be replayed says resumed: false and replays nothing", async () => {
		const hub = new LiveHub(3);
		const old = hub.cursor();
		for (let i = 0; i < 5; i += 1) {
			hub.hint({ id: String(i), topic: "coinflips" });
		}
		const other = new LiveHub();
		other.hint({ topic: "safe" });
		const connections: LiveConnection[] = [];
		for (const resumeFrom of [
			old,
			other.cursor(),
			"garbage",
			// Ahead of the hub: a position nothing was published at yet.
			hub.cursor(999),
			"00000000.3",
			"",
		]) {
			const { connection, sink } = connect(hub, ANONYMOUS_VIEWER, {
				resumeFrom,
			});
			connections.push(connection);
			expect(readyOf(sink).data).toEqual({
				live: expect.stringMatching(CURSOR_SHAPE),
				resumed: false,
				scopes: ["public"],
			});
			expect(hub.parse(readyOf(sink).data.live)).toBe(hub.head());
		}
		await sleep(40);
		for (const connection of connections) {
			expect(connection.stats().pendingTopics).toBe(0);
		}
	});

	test("a reset since the cursor means resumed: false", () => {
		const hub = new LiveHub();
		const cursor = hub.cursor();
		hub.hint({ topic: "safe" });
		hub.reset();
		const { sink } = connect(hub, ANONYMOUS_VIEWER, { resumeFrom: cursor });
		expect(readyOf(sink).data.resumed).toBe(false);
	});

	test("the id of a frame never skips a hint that is still waiting", async () => {
		const hub = new LiveHub();
		const gaps: Partial<Record<LiveTopic, number>> = { servers: 5000 };
		const { connection, sink } = connect(hub, ANONYMOUS_VIEWER, {
			gapOf: (topic) => gaps[topic] ?? 10,
		});
		hub.hint({ topic: "servers" });
		await until(() => framesOf(sink, "hints").length === 1);
		// A second `servers` change now waits for its gap; `safe` goes out.
		hub.hint({ id: oid(1), topic: "servers" });
		const waiting = hub.head();
		hub.hint({ topic: "safe" });
		await until(() => framesOf(sink, "hints").length === 2);
		expect(hub.parse(sink.lastEventId())).toBe(waiting - 1);
		// The client drops here and resumes from that id: the waiting hint is replayed.
		connection.close("client");
		const again = connect(hub, ANONYMOUS_VIEWER, {
			resumeFrom: sink.lastEventId(),
		});
		await until(() => framesOf(again.sink, "hints").length === 1);
		expect(hintsOf(again.sink)).toContainEqual({
			id: oid(1),
			topic: "servers",
		});
	});
});

describe("reset", () => {
	test("a reset is sent at once and replaces what was pending", async () => {
		const hub = new LiveHub();
		const { sink } = connect(hub, ANONYMOUS_VIEWER, { coalesceMs: 200 });
		hub.hint({ topic: "safe" });
		const entry = hub.reset();
		await until(() => framesOf(sink, "reset").length === 1);
		const reset = framesOf(sink, "reset")[0] as {
			data: { live: string };
			id: string;
		};
		expect(reset.data).toEqual({ live: reset.id });
		expect(hub.parse(reset.id)).toBe(entry.seq);
		await sleep(250);
		expect(framesOf(sink, "hints").length).toBe(0);
	});
});
