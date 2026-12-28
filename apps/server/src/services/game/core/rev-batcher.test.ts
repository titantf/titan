// A batch of changes that fails is not lost (titantf/titan#4038). The watcher
// with a real database: rev-watcher.test.ts.
import { expect, test } from "bun:test";
import { setTimeout as sleep } from "node:timers/promises";

import { createRevBatcher } from "./rev-batcher";

const until = async (done: () => boolean) => {
	const end = Date.now() + 5000;
	while (!done() && Date.now() < end) {
		// biome-ignore lint/performance/noAwaitInLoops: waits for the batcher
		await sleep(5);
	}
	expect(done()).toBe(true);
};

/** A batcher whose first `failing` tries fail; what it tried and saved. */
function batcherThat(failing: number, retryInitialMs = 1) {
	const tried: unknown[] = [];
	const saved: unknown[] = [];
	const batcher = createRevBatcher(() => undefined, {
		apply: (batch) => {
			tried.push(...batch.map(({ _id }) => _id));
			return tried.length > failing
				? Promise.resolve()
				: Promise.reject(new Error("no answer"));
		},
		retries: 2,
		retryInitialMs,
		save: (token) => {
			saved.push(token);
			return Promise.resolve();
		},
	});
	return { batcher, saved, tried };
}

test("a failed batch is tried again before the next one", async () => {
	const { batcher, saved, tried } = batcherThat(2, 50);
	batcher.push({ _id: "a" });
	await until(() => tried.length === 1);
	batcher.push({ _id: "b" });
	await until(() => batcher.lag().pending === 0);
	expect(tried).toEqual(["a", "a", "a", "b"]);
	expect(saved).toEqual(["a", "b"]);
});

test("a batch that never works does not hold the others up for good", async () => {
	const { batcher, saved, tried } = batcherThat(3);
	batcher.push({ _id: "a" });
	await until(() => batcher.lag().pending === 0);
	expect(tried).toEqual(["a", "a", "a"]);
	expect(saved).toEqual([]);
	batcher.push({ _id: "b" });
	await until(() => batcher.lag().pending === 0);
	expect(saved).toEqual(["b"]);
});

test("a server that stops leaves a failed batch for the next start", async () => {
	const { batcher, saved, tried } = batcherThat(99, 60_000);
	batcher.push({ _id: "a" });
	await until(() => tried.length === 1);
	batcher.push({ _id: "b" });
	await batcher.flush();
	expect(saved).toEqual([]);
	expect(batcher.lag().pending).toBe(2);
});
