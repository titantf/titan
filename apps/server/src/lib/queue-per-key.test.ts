// bun test apps/server/src/lib/queue-per-key.test.ts
import { describe, expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { queuePerKey } from "./queue-per-key";

describe("queuePerKey", () => {
	test("one key: in order and never two at once", async () => {
		const inQueue = queuePerKey();
		const ended: number[] = [];
		let running = 0;
		let most = 0;
		const work = (n: number, ms: number) => async () => {
			running += 1;
			most = Math.max(most, running);
			await sleep(ms);
			running -= 1;
			ended.push(n);
			return n;
		};
		const results = await Promise.all([
			inQueue("a", work(1, 15)),
			inQueue("a", work(2, 5)),
			inQueue("a", work(3, 0)),
		]);
		expect(results).toEqual([1, 2, 3]);
		expect(ended).toEqual([1, 2, 3]);
		expect(most).toBe(1);
	});

	test("another key does not wait", async () => {
		const inQueue = queuePerKey();
		let finish = () => {
			// Set below.
		};
		const slow = inQueue(
			"a",
			() =>
				new Promise<void>((resolve) => {
					finish = resolve;
				})
		);
		expect(await inQueue("b", () => Promise.resolve("done"))).toBe("done");
		finish();
		await slow;
	});

	test("a failure reaches its own caller only, and the next one runs", async () => {
		const inQueue = queuePerKey();
		const failed = inQueue("a", () => Promise.reject(new Error("no")));
		const next = inQueue("a", () => Promise.resolve("done"));
		await expect(failed).rejects.toThrow("no");
		expect(await next).toBe("done");
	});
});
