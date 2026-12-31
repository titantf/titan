import { describe, expect, test } from "bun:test";
import type { LiveTimers } from "@hype/contracts/live-connection";

import type { ChatTransportHandlers, StreamStatus } from "./chat-stream";
import {
	CATCH_UP_MAX_PAGES,
	openChatStream,
	readGap,
	STREAM_RETRY_AFTER_FALLBACK_MS,
	STREAM_RETRY_MS,
	streamRetryDelay,
} from "./chat-stream";

/** Timers run by hand: `next()` fires the earliest pending one. */
function fakeTimers() {
	let seq = 0;
	const pending = new Map<number, { ms: number; run: () => void }>();
	const timers: LiveTimers = {
		clear: (handle) => {
			pending.delete(handle as number);
		},
		set: (run, ms) => {
			seq += 1;
			pending.set(seq, { ms, run });
			return seq;
		},
	};
	/** Fires the pending timer of `ms` (the retry, not the idle check). */
	const fire = (ms: number) => {
		for (const [id, timer] of pending) {
			if (timer.ms === ms) {
				pending.delete(id);
				timer.run();
				return true;
			}
		}
		return false;
	};
	return { fire, pending, timers };
}

function fakeTransport() {
	const opened: {
		closed: boolean;
		handlers: ChatTransportHandlers;
		target: {
			channel: string;
			lastEventId: string | null;
			list?: true;
			live: string | null;
		};
	}[] = [];
	return {
		last: () => opened.at(-1),
		opened,
		transport: {
			open: (
				target: {
					channel: string;
					lastEventId: string | null;
					list?: true;
					live: string | null;
				},
				handlers: ChatTransportHandlers
			) => {
				const entry = { closed: false, handlers, target };
				opened.push(entry);
				return () => {
					entry.closed = true;
				};
			},
		},
	};
}

function setup(list?: boolean, random = 0.5) {
	const time = fakeTimers();
	const net = fakeTransport();
	const statuses: StreamStatus[] = [];
	const log: string[] = [];
	const stop = openChatStream({
		channel: "global",
		handlers: {
			onBlocks: ({ hidden }) => log.push(`blocks ${hidden.join(",")}`),
			onDelete: ({ id }) => log.push(`delete ${id}`),
			onMap: ({ item }) => log.push(`map ${item.id}`),
			onMembers: ({ players }) =>
				log.push(`members ${players.map((p) => p.steamId).join(",")}`),
			onMessage: ({ item }) => log.push(`message ${item.id}`),
			onPresence: ({ item }) => log.push(`presence ${item.id}`),
			onResync: () => log.push("resync"),
			onStatus: (s) => statuses.push(s),
		},
		list,
		live: "a.0",
		now: () => 0,
		random: () => random,
		timers: time.timers,
		transport: net.transport,
	});
	return { log, net, statuses, stop, time };
}

const ready = (resumed: boolean) =>
	`event: ready\ndata: {"live":"a.0","resumed":${resumed}}\n\n`;
const failed = { retryAfter: null, status: 0 };

describe("chat stream", () => {
	test("opens with the channel's cursor and goes live on ready", () => {
		const { log, net, statuses } = setup();
		expect(net.last()?.target).toEqual({
			channel: "global",
			lastEventId: null,
			live: "a.0",
		});
		const h = net.last()?.handlers;
		h?.onOpen();
		h?.onText(ready(true));
		h?.onText(
			'id: a.1\nevent: message\ndata: {"emotes":{},"item":{"id":"m1"}}\n\n'
		);
		h?.onText('event: delete\ndata: {"id":"m0"}\n\n');
		h?.onText(
			': heartbeat\n\nevent: typing\ndata: {"name":"x","steamId":"1"}\n\n'
		);
		expect(statuses).toEqual(["connecting", "live"]);
		expect(log).toEqual(["message m1", "delete m0"]);
	});

	test("the list's stream says it is one, and tells of blocked players", () => {
		const { log, net } = setup(true);
		expect(net.last()?.target).toEqual({
			channel: "global",
			lastEventId: null,
			list: true,
			live: "a.0",
		});
		const h = net.last()?.handlers;
		h?.onText(ready(true));
		h?.onText('event: blocks\ndata: {"hidden":["1","2"]}\n\n');
		h?.onText("event: blocks\ndata: {}\n\n");
		expect(log).toEqual(["blocks 1,2"]);
	});

	test("the member list arrives whole, also when nobody is left", () => {
		const { log, net } = setup();
		const h = net.last()?.handlers;
		h?.onText(ready(true));
		h?.onText(
			'event: members\ndata: {"players":[{"steamId":"1"},{"steamId":"2"}]}\n\n'
		);
		h?.onText('event: members\ndata: {"players":[]}\n\n');
		h?.onText("event: members\ndata: {}\n\n");
		expect(log).toEqual(["members 1,2", "members "]);
	});

	test("a map change arrives live; one without an item is skipped", () => {
		const { log, net } = setup();
		const h = net.last()?.handlers;
		h?.onText(ready(true));
		h?.onText(
			'event: map\ndata: {"item":{"id":"c1","map":"pl_upward","mode":"Payload"}}\n\n'
		);
		h?.onText("event: map\ndata: {}\n\n");
		expect(log).toEqual(["map c1"]);
	});

	test("a ready that could not resume asks for a resync", () => {
		const { log, net } = setup();
		net.last()?.handlers.onText(ready(false));
		net.last()?.handlers.onText('event: reset\ndata: {"live":"b.0"}\n\n');
		expect(log).toEqual(["resync", "resync"]);
	});

	test("reconnects from the last event id", () => {
		const { net, time } = setup();
		net.last()?.handlers.onText(ready(true));
		net
			.last()
			?.handlers.onText(
				'id: a.7\nevent: message\ndata: {"emotes":{},"item":{"id":"m7"}}\n\n'
			);
		net.last()?.handlers.onEnd(failed);
		expect(net.opened[0]?.closed).toBe(true);
		expect(time.fire(STREAM_RETRY_MS)).toBe(true);
		expect(net.last()?.target.lastEventId).toBe("a.7");
	});

	test("three failed connects in a row fall back to polling, then retry within a minute", () => {
		const { net, statuses, time } = setup();
		net.last()?.handlers.onEnd(failed);
		time.fire(STREAM_RETRY_MS);
		net.last()?.handlers.onEnd(failed);
		time.fire(STREAM_RETRY_MS);
		net.last()?.handlers.onEnd(failed);
		expect(statuses.at(-1)).toBe("fallback");
		expect(time.fire(STREAM_RETRY_MS)).toBe(false);
		expect(time.fire(STREAM_RETRY_AFTER_FALLBACK_MS * 0.75)).toBe(true);
		// Still polling while the retry connects; live again once it is ready.
		expect(statuses.at(-1)).toBe("fallback");
		net.last()?.handlers.onText(ready(true));
		expect(statuses.at(-1)).toBe("live");
	});

	test("windows refused together come back spread out", () => {
		expect(streamRetryDelay(false, 0)).toBe(1500);
		expect(streamRetryDelay(false, 1)).toBe(4500);
		expect(streamRetryDelay(true, 0)).toBe(30_000);
		expect(streamRetryDelay(true, 1)).toBe(60_000);
		const early = setup(false, 0);
		early.net.last()?.handlers.onEnd(failed);
		expect(early.time.fire(1500)).toBe(true);
		// The server spreads the wait it asks for itself: taken as it is.
		early.net.last()?.handlers.onText(`retry: 2000\n${ready(true)}`);
		early.net.last()?.handlers.onEnd(failed);
		expect(early.time.fire(2000)).toBe(true);
	});

	test("an old connection's late events are ignored after stop", () => {
		const { log, net, stop, time } = setup();
		const first = net.last()?.handlers;
		stop();
		first?.onText(
			'event: message\ndata: {"emotes":{},"item":{"id":"late"}}\n\n'
		);
		first?.onEnd(failed);
		expect(log).toEqual([]);
		expect(net.opened.length).toBe(1);
		expect(time.pending.size).toBe(0);
	});
});

describe("catching up", () => {
	const page = (after: string, hasMore: boolean) => ({
		cursor: { after, before: null, eventsAfter: null },
		hasMore,
	});
	/** Answers with `pages` in turn; an Error fails that read. */
	function setupGap(pages: (Error | ReturnType<typeof page>)[]) {
		const asked: (string | null)[] = [];
		const shown: (string | null)[] = [];
		let stopped = false;
		const run = (onRead?: () => void) =>
			readGap({
				after: "m0",
				apply: (data: ReturnType<typeof page>) => shown.push(data.cursor.after),
				read: (after) => {
					const next = pages[asked.length] ?? new Error("no such page");
					asked.push(after);
					onRead?.();
					return next instanceof Error
						? Promise.reject(next)
						: Promise.resolve(next);
				},
				stopped: () => stopped,
			});
		return {
			asked,
			run,
			shown,
			stop: () => {
				stopped = true;
			},
		};
	}

	test("reads on while there is more, each page from the end of the last", async () => {
		const { asked, run, shown } = setupGap([
			page("m50", true),
			page("m100", true),
			page("m120", false),
		]);
		await run();
		expect(asked).toEqual(["m0", "m50", "m100"]);
		expect(shown).toEqual(["m50", "m100", "m120"]);
	});

	test("a later page that fails keeps the lines already read", async () => {
		const { run, shown } = setupGap([page("m50", true), new Error("offline")]);
		await expect(run()).rejects.toThrow("offline");
		expect(shown).toEqual(["m50"]);
	});

	test("after a channel switch nothing more is added or asked", async () => {
		const { asked, run, shown, stop } = setupGap([
			page("m50", true),
			page("m100", true),
			page("m120", false),
		]);
		await run(() => {
			if (asked.length === 2) {
				stop();
			}
		});
		expect(asked).toEqual(["m0", "m50"]);
		expect(shown).toEqual(["m50"]);
	});

	test("stops at the page limit, and on a page that leads nowhere", async () => {
		const endless = setupGap(
			Array.from({ length: CATCH_UP_MAX_PAGES + 5 }, (_, i) =>
				page(`p${i}`, true)
			)
		);
		await endless.run();
		expect(endless.asked.length).toBe(CATCH_UP_MAX_PAGES);
		const stuck = setupGap([page("m0", true), page("m0", true)]);
		await stuck.run();
		expect(stuck.asked).toEqual(["m0"]);
	});
});
