// bun test apps/server/src/services/stats/cache.test.ts
// The stale-while-revalidate side of the stats cache (titan#475); its bound
// is tested in stats.test.ts.
import { describe, expect, setSystemTime, test } from "bun:test";

import {
	CACHE_SWEEP_MS,
	cached,
	cacheSize,
	clearCache,
	MAX_CACHE_ENTRIES,
} from "./cache";

/** A load whose answers are released by hand, counting its calls. */
function gatedLoad() {
	const calls: Array<{
		resolve: (v: number) => void;
		reject: (e: Error) => void;
	}> = [];
	const load = () =>
		new Promise<number>((resolve, reject) => {
			calls.push({ reject, resolve });
		});
	return { calls, load };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 5));

describe("stale cache", () => {
	test("an expired value answers at once while one reload runs", async () => {
		clearCache("stale:");
		const { calls, load } = gatedLoad();
		const first = cached("stale:a", 1, load, 60_000);
		calls[0]?.resolve(1);
		expect(await first).toBe(1);
		await tick();
		// Expired: the old value answers, and only one reload starts.
		expect(await cached("stale:a", 60_000, load, 60_000)).toBe(1);
		expect(await cached("stale:a", 60_000, load, 60_000)).toBe(1);
		expect(calls).toHaveLength(2);
		calls[1]?.resolve(2);
		await tick();
		expect(await cached("stale:a", 60_000, load, 60_000)).toBe(2);
		expect(calls).toHaveLength(2);
	});

	test("a failed reload keeps the old value and is tried again", async () => {
		clearCache("stale:");
		const { calls, load } = gatedLoad();
		const first = cached("stale:b", 1, load, 60_000);
		calls[0]?.resolve(1);
		await first;
		await tick();
		expect(await cached("stale:b", 1, load, 60_000)).toBe(1);
		calls[1]?.reject(new Error("db down"));
		await tick();
		expect(await cached("stale:b", 60_000, load, 60_000)).toBe(1);
		expect(calls).toHaveLength(3);
		calls[2]?.resolve(3);
		await tick();
		expect(await cached("stale:b", 60_000, load, 60_000)).toBe(3);
	});

	test("without staleMs an expired value is worked out again first", async () => {
		clearCache("stale:");
		expect(await cached("stale:c", 1, async () => 1)).toBe(1);
		await tick();
		expect(await cached("stale:c", 1, async () => 2)).toBe(2);
	});

	test("a full cache drops plain entries before a stale board", async () => {
		clearCache();
		await cached("stale:keep", 1, async () => 1, 60_000);
		await Promise.all(
			Array.from({ length: MAX_CACHE_ENTRIES + 10 }, (_, i) =>
				cached(`plain:${i}`, 60_000, async () => i)
			)
		);
		await tick();
		expect(await cached("stale:keep", 60_000, async () => 2, 60_000)).toBe(1);
		clearCache();
	});

	test("expired values leave the memory long before it is full", async () => {
		clearCache();
		const now = Date.now();
		try {
			await cached("old:a", 1000, async () => 1);
			await cached("old:b", 1000, async () => 1, 10 * CACHE_SWEEP_MS);
			setSystemTime(new Date(now + 2 * CACHE_SWEEP_MS));
			await cached("new", 1000, async () => 1);
			// old:b is still served while a new one loads.
			expect(cacheSize()).toBe(2);
		} finally {
			setSystemTime();
			clearCache();
		}
	});

	test("a value past its stale window is worked out again first", async () => {
		clearCache("stale:");
		expect(await cached("stale:d", 1, async () => 1, 1)).toBe(1);
		await tick();
		expect(await cached("stale:d", 1, async () => 2, 1)).toBe(2);
	});
});
