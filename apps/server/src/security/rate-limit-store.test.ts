// security-ratelimit-memory-sweep-quadratic: the in-memory rate-limit store
// must stay O(1) per hit under a flood of distinct keys (it used to scan the
// whole Map on every hit above 50k buckets) and must stay bounded in size.
import { describe, expect, test } from "bun:test";
import { MemoryRateLimitStore } from "../lib/memory-rate-limit";

const WINDOW = 60_000;

describe("MemoryRateLimitStore", () => {
	test("60k distinct keys, then each hit stays far below 1 ms", () => {
		const store = new MemoryRateLimitStore();
		const now = 1_000_000;
		const fill = performance.now();
		for (let i = 0; i < 60_000; i += 1) {
			store.hit(`flood:${i}`, WINDOW, now);
		}
		const fillMs = performance.now() - fill;
		// Was ~2.8 s for the 2k keys after the 50k threshold.
		expect(fillMs).toBeLessThan(1000);

		const hits = 2000;
		const start = performance.now();
		for (let i = 0; i < hits; i += 1) {
			store.hit(i % 2 ? "victim" : `flood:new:${i}`, WINDOW, now + 1);
		}
		const perHitMs = (performance.now() - start) / hits;
		// Was ~1.1 ms per hit (a full Map scan); O(1) is ~1 µs.
		expect(perHitMs).toBeLessThan(0.05);
	});

	test("counts per key within a window and restarts after it", () => {
		const store = new MemoryRateLimitStore();
		expect(store.hit("a", WINDOW, 0).count).toBe(1);
		expect(store.hit("a", WINDOW, 10).count).toBe(2);
		expect(store.hit("b", WINDOW, 10).count).toBe(1);
		const next = store.hit("a", WINDOW, WINDOW + 1);
		expect(next.count).toBe(1);
		expect(next.resetAt).toBe(2 * WINDOW + 1);
	});

	test("expired buckets are swept from the front", () => {
		const store = new MemoryRateLimitStore();
		for (let i = 0; i < 1000; i += 1) {
			store.hit(`k${i}`, WINDOW, i);
		}
		expect(store.size).toBe(1000);
		// Everything but the last 10 buckets has expired.
		store.hit("late", WINDOW, WINDOW + 990);
		expect(store.size).toBe(10);
	});

	test("windows of different lengths are swept independently", () => {
		const store = new MemoryRateLimitStore();
		store.hit("long", 10 * WINDOW, 0);
		store.hit("short", 1000, 0);
		store.hit("short2", 1000, 5000);
		expect(store.size).toBe(2);
		expect(store.hit("long", 10 * WINDOW, 5000).count).toBe(2);
	});

	test("a hard cap evicts the oldest buckets", () => {
		const store = new MemoryRateLimitStore(100);
		for (let i = 0; i < 1000; i += 1) {
			store.hit(`k${i}`, WINDOW, 0);
		}
		expect(store.size).toBe(100);
		// The newest keys are still counted; the oldest were evicted.
		expect(store.hit("k999", WINDOW, 1).count).toBe(2);
		expect(store.hit("k0", WINDOW, 1).count).toBe(1);
		// The cap prefers the window just written but can evict others.
		const mixed = new MemoryRateLimitStore(2);
		mixed.hit("a", WINDOW, 0);
		mixed.hit("b", WINDOW, 0);
		mixed.hit("c", 1000, 0);
		expect(mixed.size).toBe(2);
		expect(mixed.hit("c", 1000, 1).count).toBe(2);
	});
});
