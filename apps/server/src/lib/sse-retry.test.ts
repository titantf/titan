import { expect, test } from "bun:test";

import { sseRetryMs } from "./sse-retry";

test("the wait before a reconnect lies between 1 and 6 seconds", () => {
	expect(sseRetryMs(0)).toBe(1000);
	expect(sseRetryMs(0.5)).toBe(3500);
	expect(sseRetryMs(0.999_99)).toBe(6000);
});

test("every stream gets its own wait, in whole milliseconds", () => {
	const waits = Array.from({ length: 50 }, () => sseRetryMs());
	expect(new Set(waits).size).toBeGreaterThan(10);
	expect(waits.every(Number.isInteger)).toBe(true);
});
