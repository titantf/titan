/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { LiveHint } from "@hype/contracts/live";
import type { LiveState } from "@/lib/live/status-store";
import { type LiveClientOptions, startLiveClient } from "./client";
import { electLeader } from "./leader";
import { readRelayMessage } from "./relay";
import {
	fakeChannels,
	fakeClock,
	fakeLocks,
	fakeStreams,
	flush,
} from "./test-fakes";

/** What one tab's live client reported. */
function tabSink() {
	const seen = {
		hints: [] as LiveHint[][],
		resyncs: 0,
		starts: 0,
		states: [] as LiveState[],
	};
	return {
		seen,
		sink: {
			hints: (h: LiveHint[]) => seen.hints.push(h),
			resync: () => {
				seen.resyncs += 1;
			},
			started: () => {
				seen.starts += 1;
			},
			state: (s: LiveState) => seen.states.push(s),
		},
		status: () => seen.states.at(-1)?.status,
	};
}

/** One fake browser: tabs share its locks, channels and network. */
function browser() {
	const locks = fakeLocks();
	const channels = fakeChannels();
	const streams = fakeStreams();
	const time = fakeClock();
	const tab = (overrides: Partial<LiveClientOptions> = {}) => {
		const out = tabSink();
		const client = startLiveClient({
			channel: channels.create(),
			clock: time.clock,
			locks: locks.locks,
			openStream: streams.open,
			sink: out.sink,
			...overrides,
		});
		return { client, ...out };
	};
	return { channels, locks, streams, tab, time };
}

const READY = { live: "c0", resumed: false, scopes: ["public" as const] };

describe("one live stream per browser", () => {
	test("the first tab leads and relays; the others open no stream", async () => {
		const b = browser();
		const a = b.tab();
		const c = b.tab();
		await flush();
		expect(b.streams.opened).toHaveLength(1);
		expect(b.locks.waiting()).toBe(1);
		// The follower asked and got the leader's state.
		expect(c.status()).toBe("connecting");

		b.streams.latest().emit("ready", READY, "c1");
		expect(a.status()).toBe("open");
		expect(c.status()).toBe("open");
		expect(c.seen.states.at(-1)?.scopes).toEqual(["public"]);
		expect(a.seen.resyncs).toBe(1);
		expect(c.seen.resyncs).toBe(1);

		b.streams.latest().emit("hints", { hints: [{ topic: "servers" }] }, "c2");
		expect(a.seen.hints).toEqual([[{ topic: "servers" }]]);
		expect(c.seen.hints).toEqual([[{ topic: "servers" }]]);
	});

	test("a new page does not refetch, but the tabs that were open before it do", async () => {
		const b = browser();
		const a = b.tab({ pageAge: () => 500 });
		const c = b.tab({ pageAge: () => 9000 });
		await flush();
		b.streams.latest().emit("ready", { ...READY, resumed: true }, "c1");
		expect([a.seen.starts, a.seen.resyncs]).toEqual([1, 0]);
		expect([c.seen.starts, c.seen.resyncs]).toEqual([0, 1]);
	});

	test("when the leader closes, the next tab takes over from its cursor", async () => {
		const b = browser();
		const a = b.tab();
		const c = b.tab();
		b.streams.latest().emit("ready", READY, "c1");
		b.streams.latest().emit("hints", { hints: [{ topic: "jackpot" }] }, "c8");
		a.client.stop();
		await flush();
		expect(b.streams.opened[0]?.closed).toBe(true);
		expect(b.streams.opened).toHaveLength(2);
		expect(b.streams.latest().url).toBe("/api/live?presence=1&live=c8");
		b.streams.latest().emit("ready", { ...READY, resumed: true }, "c9");
		expect(c.status()).toBe("open");
		// Resumed: nothing was missed, nothing to refetch again.
		expect(c.seen.resyncs).toBe(1);
	});

	test("a tab whose viewer changed makes the leader reopen the stream", async () => {
		const b = browser();
		const a = b.tab();
		const c = b.tab();
		await flush();
		a.client.setViewer("u1");
		c.client.setViewer("u1");
		expect(b.streams.opened).toHaveLength(1);
		// Signed out in tab c: the stream must drop the session's scopes.
		c.client.setViewer(null);
		expect(b.streams.opened).toHaveLength(2);
		expect(b.streams.opened[0]?.closed).toBe(true);
		a.client.setViewer(null);
		expect(b.streams.opened).toHaveLength(2);
	});

	test("a tab that leaves the queue never leads", async () => {
		const b = browser();
		b.tab();
		const c = b.tab();
		c.client.stop();
		await flush();
		expect(b.locks.waiting()).toBe(0);
		expect(b.streams.opened).toHaveLength(1);
	});

	test("without Web Locks every tab holds its own stream", () => {
		const b = browser();
		const a = b.tab({ locks: null });
		b.tab({ locks: null });
		expect(b.streams.opened).toHaveLength(2);
		b.streams.opened[0]?.emit("ready", READY);
		expect(a.status()).toBe("open");
	});

	test("without EventSource the tab stays on polling", () => {
		const b = browser();
		const a = b.tab({ openStream: null });
		expect(a.status()).toBe("fallback");
		expect(b.streams.opened).toHaveLength(0);
	});

	test("refused locks: the tab leads alone rather than never get hints", async () => {
		const b = browser();
		const out = tabSink();
		startLiveClient({
			channel: b.channels.create(),
			clock: b.time.clock,
			locks: { request: () => Promise.reject(new Error("SecurityError")) },
			openStream: b.streams.open,
			sink: out.sink,
		});
		await flush();
		expect(b.streams.opened).toHaveLength(1);
	});
});

describe("leader election", () => {
	test("leading ends and the lock passes on when the leader resigns", async () => {
		const { locks, waiting } = fakeLocks();
		const log: string[] = [];
		const resignA = electLeader(locks, () => {
			log.push("a leads");
			return () => log.push("a resigns");
		});
		electLeader(locks, () => {
			log.push("b leads");
			return () => log.push("b resigns");
		});
		expect(waiting()).toBe(1);
		resignA();
		resignA();
		await flush();
		expect(log).toEqual(["a leads", "a resigns", "b leads"]);
	});
});

describe("relay messages", () => {
	test("only well-formed messages are read", () => {
		expect(readRelayMessage({ kind: "ask" })).toEqual({ kind: "ask" });
		expect(
			readRelayMessage({
				cursor: null,
				hints: [{ topic: "me" }],
				kind: "hints",
			})
		).toEqual({ cursor: null, hints: [{ topic: "me" }], kind: "hints" });
		expect(
			readRelayMessage({
				cursor: "c",
				hints: [{ topic: "nope" }],
				kind: "hints",
			})
		).toBeNull();
		expect(
			readRelayMessage({
				cursor: "c",
				kind: "state",
				state: { scopes: [], status: "sleeping" },
			})
		).toBeNull();
		expect(readRelayMessage({ kind: "viewer", viewer: 5 })).toBeNull();
		expect(readRelayMessage("ask")).toBeNull();
		expect(readRelayMessage(null)).toBeNull();
	});
});
