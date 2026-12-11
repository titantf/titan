// The shared replay ring of the live hubs (chat and live hints).
import { describe, expect, test } from "bun:test";

import { ChatHub } from "../services/chat/live/hub";
import { beginDrain, drainListenerCount, resetDrain } from "./drain";
import { EventRing } from "./event-ring";

describe("EventRing", () => {
	test("numbers events and replays what a cursor missed", () => {
		const ring = new EventRing<string>(10);
		expect(ring.head()).toBe(0);
		const start = ring.cursor();
		ring.publish("a");
		ring.publish("b");
		expect(ring.head()).toBe(2);
		const from = ring.parse(start);
		expect(from).toBe(0);
		expect(ring.since(from ?? -1)?.map((e) => e.event)).toEqual(["a", "b"]);
		expect(ring.since(2)).toEqual([]);
	});

	test("a cursor of another boot, a malformed one or one ahead of the ring is not parsed", () => {
		const ring = new EventRing<string>(10);
		const other = new EventRing<string>(10);
		other.publish("x");
		expect(ring.parse(other.cursor())).toBeNull();
		expect(ring.parse(`${ring.boot}.5`)).toBeNull();
		for (const bad of [
			"",
			null,
			undefined,
			"abc",
			`${ring.boot}.`,
			`${ring.boot}.-1`,
			`${ring.boot}.1e3`,
			`${ring.boot}.0 `,
			`${ring.boot}.${"9".repeat(16)}`,
			`../${ring.boot}.0`,
		]) {
			expect(ring.parse(bad)).toBeNull();
		}
	});

	test("events older than the ring cannot be replayed", () => {
		const ring = new EventRing<number>(3);
		for (let i = 1; i <= 5; i += 1) {
			ring.publish(i);
		}
		expect(ring.since(1)).toBeNull();
		expect(ring.since(2)?.map((e) => e.event)).toEqual([3, 4, 5]);
		expect(ring.since(9)).toBeNull();
	});

	test("subscribers get every event until they unsubscribe; one that throws does not stop the others", () => {
		const ring = new EventRing<string>(10);
		const seen: string[] = [];
		const stopBad = ring.subscribe(() => {
			throw new Error("consumer bug");
		});
		const stop = ring.subscribe((entry) => seen.push(entry.event));
		expect(ring.listenerCount()).toBe(2);
		ring.publish("a");
		stop();
		stopBad();
		ring.publish("b");
		expect(seen).toEqual(["a"]);
		expect(ring.listenerCount()).toBe(0);
	});
});

describe("ChatHub on the shared ring", () => {
	test("entries carry a memo and collect() reports a gap on reset", () => {
		const hub = new ChatHub(10);
		const first = hub.publish({ id: "1", kind: "delete" });
		expect(first.memo).toBeInstanceOf(Map);
		expect(first.seq).toBe(1);
		hub.publish({ id: "2", kind: "delete" });
		const all = hub.collect(0, () => true, 10);
		expect(all.gap).toBe(false);
		expect(all.entries.map((e) => e.seq)).toEqual([1, 2]);
		hub.publish({ kind: "reset" });
		expect(hub.collect(0, () => true, 10).gap).toBe(true);
		expect(hub.collect(3, () => true, 10)).toEqual({
			entries: [],
			gap: false,
			seq: 3,
		});
	});

	test("changed() resolves at the next event and releases its listener", async () => {
		const hub = new ChatHub(10);
		const wait = hub.changed(5000);
		expect(hub.listenerCount()).toBe(1);
		hub.publish({ id: "1", kind: "delete" });
		await wait;
		expect(hub.listenerCount()).toBe(0);
	});

	test("changed() resolves when the process starts to shut down, and does not wait after", async () => {
		const hub = new ChatHub(10);
		try {
			const wait = hub.changed(5000);
			expect(drainListenerCount()).toBe(1);
			const started = Date.now();
			beginDrain();
			await wait;
			await hub.changed(5000);
			expect(Date.now() - started).toBeLessThan(1000);
			expect(hub.listenerCount()).toBe(0);
			expect(drainListenerCount()).toBe(0);
		} finally {
			resetDrain();
		}
	});

	test("changed() that ended by an event leaves no drain listener", async () => {
		const hub = new ChatHub(10);
		const wait = hub.changed(5000);
		hub.publish({ id: "1", kind: "delete" });
		await wait;
		expect(drainListenerCount()).toBe(0);
	});
});
