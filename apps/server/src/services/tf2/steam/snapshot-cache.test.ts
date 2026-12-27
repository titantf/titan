// The Steam module's in-memory cache: entries kept for keepMs, the caller
// judging freshness by storedAt, and the two caps (entries and total weight)
// dropping the least recently used first.
import { describe, expect, test } from "bun:test";

import { createSnapshotCache } from "./snapshot-cache";

function clock(start = 1_000_000) {
	let now = start;
	return {
		advance: (ms: number) => {
			now += ms;
		},
		now: () => now,
	};
}

describe("createSnapshotCache", () => {
	test("answers what was stored with when it was stored", () => {
		const time = clock();
		const cache = createSnapshotCache<string>({
			keepMs: 1000,
			maxEntries: 10,
			now: time.now,
		});
		cache.set("a", "one");
		time.advance(400);
		expect(cache.get("a")).toEqual({ storedAt: 1_000_000, value: "one" });
		expect(cache.get("b")).toBeUndefined();
		expect(cache.size).toBe(1);
	});

	test("drops an entry keepMs after it was stored", () => {
		const time = clock();
		const cache = createSnapshotCache<string>({
			keepMs: 1000,
			maxEntries: 10,
			now: time.now,
		});
		cache.set("a", "one", 3);
		time.advance(999);
		expect(cache.get("a")?.value).toBe("one");
		time.advance(1);
		expect(cache.get("a")).toBeUndefined();
		expect(cache.size).toBe(0);
		expect(cache.weight).toBe(0);
	});

	test("storing again replaces the value, the time and the weight", () => {
		const time = clock();
		const cache = createSnapshotCache<string>({
			keepMs: 10_000,
			maxEntries: 10,
			now: time.now,
		});
		cache.set("a", "one", 5);
		time.advance(100);
		cache.set("a", "two", 2);
		expect(cache.get("a")).toEqual({ storedAt: 1_000_100, value: "two" });
		expect(cache.size).toBe(1);
		expect(cache.weight).toBe(2);
	});

	test("past maxEntries the least recently used entry goes first", () => {
		const cache = createSnapshotCache<number>({
			keepMs: 60_000,
			maxEntries: 2,
		});
		cache.set("a", 1);
		cache.set("b", 2);
		// Reading a makes b the least recently used.
		cache.get("a");
		cache.set("c", 3);
		expect(cache.get("b")).toBeUndefined();
		expect(cache.get("a")?.value).toBe(1);
		expect(cache.get("c")?.value).toBe(3);
		expect(cache.size).toBe(2);
	});

	test("past maxWeight old entries go until the total fits", () => {
		const cache = createSnapshotCache<string>({
			keepMs: 60_000,
			maxEntries: 100,
			maxWeight: 10,
		});
		cache.set("a", "a", 4);
		cache.set("b", "b", 4);
		cache.set("c", "c", 5);
		expect(cache.get("a")).toBeUndefined();
		expect(cache.get("b")?.value).toBe("b");
		expect(cache.get("c")?.value).toBe("c");
		expect(cache.weight).toBe(9);
	});

	test("an entry heavier than maxWeight is not kept, and drops its older copy", () => {
		const cache = createSnapshotCache<string>({
			keepMs: 60_000,
			maxEntries: 100,
			maxWeight: 10,
		});
		cache.set("a", "small", 2);
		cache.set("b", "other", 3);
		cache.set("a", "huge", 11);
		expect(cache.get("a")).toBeUndefined();
		expect(cache.get("b")?.value).toBe("other");
		expect(cache.weight).toBe(3);
	});

	test("an expired entry goes when another one comes in", () => {
		const time = clock();
		const cache = createSnapshotCache<string>({
			keepMs: 1000,
			maxEntries: 10,
			now: time.now,
		});
		cache.set("once", "a visitor's backpack", 900);
		time.advance(500);
		cache.set("b", "two", 1);
		expect(cache.size).toBe(2);
		time.advance(500);
		cache.set("c", "three", 1);
		expect(cache.size).toBe(2);
		expect(cache.weight).toBe(2);
	});

	test("clear empties it", () => {
		const cache = createSnapshotCache<string>({ keepMs: 1000, maxEntries: 5 });
		cache.set("a", "one", 2);
		cache.set("b", "two", 2);
		cache.clear();
		expect(cache.size).toBe(0);
		expect(cache.weight).toBe(0);
		expect(cache.get("a")).toBeUndefined();
	});

	test("null is a value it keeps (a profile name nobody has)", () => {
		const cache = createSnapshotCache<string | null>({
			keepMs: 1000,
			maxEntries: 5,
		});
		cache.set("nobody", null);
		expect(cache.get("nobody")?.value).toBeNull();
	});
});
