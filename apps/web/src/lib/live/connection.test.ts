/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LiveHint, LiveScope } from "@hype/contracts/live";
import type { LiveState } from "@/lib/live/status-store";
import { openLiveConnection } from "./connection";
import { fakeClock, fakeStreams } from "./test-fakes";

function setup(cursor: string | null = null, pageAge?: () => number) {
	const streams = fakeStreams();
	const time = fakeClock();
	const states: LiveState[] = [];
	const hints: LiveHint[][] = [];
	let resyncs = 0;
	let starts = 0;
	const connection = openLiveConnection({
		clock: time.clock,
		cursor,
		open: streams.open,
		pageAge,
		sink: {
			hints: (h) => hints.push(h),
			resync: () => {
				resyncs += 1;
			},
			started: () => {
				starts += 1;
			},
			state: (s) => states.push(s),
		},
	});
	return {
		connection,
		hints,
		resyncs: () => resyncs,
		starts: () => starts,
		status: () => states.at(-1)?.status,
		streams,
		time,
	};
}

const ready = (resumed: boolean, scopes: LiveScope[] = ["public"]) => ({
	live: "c0",
	resumed,
	scopes,
});

describe("live connection", () => {
	test("ready opens the stream; a fresh start refetches everything live", () => {
		const t = setup();
		expect(t.status()).toBe("connecting");
		expect(t.streams.latest().url).toBe("/api/live?presence=1");
		t.streams.latest().emit("ready", ready(false), "c1");
		expect(t.status()).toBe("open");
		expect(t.connection.current().scopes).toEqual(["public"]);
		expect(t.resyncs()).toBe(1);
		expect(t.connection.cursor()).toBe("c1");
	});

	test("a page's first stream tells its age and does not refetch everything", () => {
		let age = 840;
		const t = setup(null, () => age);
		expect(t.streams.latest().url).toBe("/api/live?presence=1&age=840");
		age = 1000;
		t.streams.latest().emit("ready", ready(true), "c1");
		expect([t.starts(), t.resyncs()]).toEqual([1, 0]);
		// Later on the cursor says where to continue.
		t.streams.latest().fail(true);
		t.time.advance(750);
		expect(t.streams.latest().url).toBe("/api/live?presence=1&live=c1");
		t.streams.latest().emit("ready", ready(true), "c2");
		expect([t.starts(), t.resyncs()]).toEqual([1, 0]);
	});

	test("the age counts only when it is right: else everything is refetched", () => {
		// The server cannot look back that far.
		const unknown = setup(null, () => 840);
		unknown.streams.latest().emit("ready", ready(false));
		expect([unknown.starts(), unknown.resyncs()]).toEqual([0, 1]);

		// The connect took so long that the age was no longer true.
		let age = 840;
		const slow = setup(null, () => age);
		age = 1700;
		slow.streams.latest().emit("ready", ready(true));
		expect([slow.starts(), slow.resyncs()]).toEqual([0, 1]);

		// The browser tried again by itself, with the age of the first try.
		const again = setup(null, () => 840);
		again.streams.latest().fail();
		again.streams.latest().emit("ready", ready(true));
		expect([again.starts(), again.resyncs()]).toEqual([0, 1]);

		// A page that has been open for longer does not tell it.
		const old = setup(null, () => 61_000);
		expect(old.streams.latest().url).toBe("/api/live?presence=1");
	});

	test("a resumed stream refetches nothing; reset refetches everything", () => {
		const t = setup("c9");
		expect(t.streams.latest().url).toBe("/api/live?presence=1&live=c9");
		t.streams.latest().emit("ready", ready(true));
		expect(t.resyncs()).toBe(0);
		// No SSE id on ready: the cursor is its `live` field.
		expect(t.connection.cursor()).toBe("c0");
		t.streams.latest().emit("reset", { live: "c5" }, "c5");
		expect(t.resyncs()).toBe(1);
		expect(t.connection.cursor()).toBe("c5");
	});

	test("hints reach the sink with their cursor; empty or bad frames do not", () => {
		const t = setup();
		const source = t.streams.latest();
		source.emit("ready", ready(true));
		source.emit("hints", { hints: [{ id: "4", topic: "coinflips" }] }, "c2");
		source.emit("hints", { hints: [] }, "c3");
		source.emit("hints", "garbage", "c4");
		expect(t.hints).toEqual([[{ id: "4", topic: "coinflips" }]]);
		expect(t.connection.cursor()).toBe("c4");
	});

	test("browser retries count as failures; the third falls back and waits a minute", () => {
		const t = setup();
		const source = t.streams.latest();
		source.fail();
		expect(t.status()).toBe("connecting");
		source.fail();
		expect(t.status()).toBe("connecting");
		// The browser is still retrying this source by itself.
		expect(source.closed).toBe(false);
		source.fail();
		expect(t.status()).toBe("fallback");
		expect(source.closed).toBe(true);
		expect(t.time.pending()).toEqual([45_000]);

		t.time.advance(45_000);
		expect(t.streams.opened).toHaveLength(2);
		// Retrying from the fallback does not flicker back to connecting.
		expect(t.status()).toBe("fallback");
		t.streams.latest().fail(true);
		expect(t.status()).toBe("fallback");
		t.time.advance(45_000);
		t.streams.latest().emit("ready", ready(true));
		expect(t.status()).toBe("open");
	});

	test("a stream the browser gave up on reopens with back-off and the cursor", () => {
		const t = setup();
		t.streams.latest().emit("ready", ready(false), "c7");
		t.streams.latest().fail(true);
		expect(t.status()).toBe("connecting");
		expect(t.time.pending()).toEqual([750]);
		t.time.advance(750);
		expect(t.streams.latest().url).toBe("/api/live?presence=1&live=c7");
		t.streams.latest().fail(true);
		expect(t.time.pending()).toEqual([1500]);
	});

	test("a new session's scopes refetch everything even when resumed", () => {
		const t = setup();
		t.streams.latest().emit("ready", ready(false));
		t.connection.reconnect();
		expect(t.streams.opened[0]?.closed).toBe(true);
		expect(t.status()).toBe("connecting");
		t.streams.latest().emit("ready", ready(true, ["public", "own"]));
		expect(t.resyncs()).toBe(2);
		t.connection.reconnect();
		t.streams.latest().emit("ready", ready(true, ["public", "own"]));
		expect(t.resyncs()).toBe(2);
	});

	test("a stream that died in sleep is replaced from its cursor", () => {
		const t = setup();
		const dead = t.streams.latest();
		dead.emit("ready", ready(false), "c1");
		dead.emit("ping", {}, "c2");
		t.time.sleep(44_000);
		t.connection.checkSilence();
		expect(t.streams.opened).toHaveLength(1);
		t.time.sleep(3_600_000);
		t.connection.checkSilence();
		expect(dead.closed).toBe(true);
		expect(t.status()).toBe("connecting");
		expect(t.streams.latest().url).toBe("/api/live?presence=1&live=c2");
		t.streams.latest().emit("ready", ready(true), "c3");
		expect(t.status()).toBe("open");
		// Resumed: the server sent what was missed.
		expect(t.resyncs()).toBe(1);
	});

	test("every event is a sign of life; a server without pings is left alone", () => {
		const t = setup();
		const source = t.streams.latest();
		source.emit("ready", ready(false), "c1");
		t.time.sleep(120_000);
		t.connection.checkSilence();
		expect(t.streams.opened).toHaveLength(1);
		source.emit("ping", {}, "c2");
		t.time.sleep(40_000);
		source.emit("hints", { hints: [{ topic: "servers" }] }, "c3");
		t.time.sleep(40_000);
		t.connection.checkSilence();
		expect(t.streams.opened).toHaveLength(1);
	});

	test("connects that never answer end in the fallback, which keeps trying", () => {
		const t = setup();
		for (const status of ["connecting", "connecting", "fallback"]) {
			t.time.sleep(45_000);
			t.connection.checkSilence();
			expect(t.status()).toBe(status as LiveState["status"]);
		}
		expect(t.streams.opened).toHaveLength(4);
		t.streams.latest().emit("ready", ready(true));
		expect(t.status()).toBe("open");
	});

	test("a retry that waits is not started a second time", () => {
		const t = setup();
		t.streams.latest().fail(true);
		t.time.sleep(60_000);
		t.connection.checkSilence();
		expect(t.streams.opened).toHaveLength(1);
		t.time.advance(0);
		expect(t.streams.opened).toHaveLength(2);
	});

	test("close stops retries and ignores the old source", () => {
		const t = setup();
		const source = t.streams.latest();
		source.fail(true);
		t.connection.close();
		expect(t.time.pending()).toEqual([]);
		source.fail(true);
		t.time.advance(120_000);
		expect(t.streams.opened).toHaveLength(1);
	});
});
