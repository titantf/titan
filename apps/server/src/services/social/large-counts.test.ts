// The memory for large counts (#1459): a large one is counted once and then
// behind the answer, a small one on every call.
import { describe, expect, test } from "bun:test";

import { FRESH_MS, KEPT_MS, LARGE_COUNT, rememberLarge } from "./large-counts";

/** A counter whose answer and clock the test sets. */
function counter(first: number) {
	const state = {
		asked: 0,
		count: first,
		fails: false as boolean,
		now: 1000,
	};
	const read = rememberLarge(
		() => {
			state.asked += 1;
			return state.fails
				? Promise.reject(new Error("no database"))
				: Promise.resolve(state.count);
		},
		() => state.now
	);
	return { read: () => read("a"), state };
}

/** Lets a count that runs behind the answer finish. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("rememberLarge", () => {
	test("counts a small number on every call", async () => {
		const { read, state } = counter(LARGE_COUNT - 2);
		expect(await read()).toBe(LARGE_COUNT - 2);
		state.count += 1;
		expect(await read()).toBe(LARGE_COUNT - 1);
		expect(state.asked).toBe(2);
	});

	test("answers a large number from memory while it is fresh", async () => {
		const { read, state } = counter(LARGE_COUNT);
		await read();
		state.count += 5;
		state.now += FRESH_MS - 1;
		expect(await read()).toBe(LARGE_COUNT);
		expect(state.asked).toBe(1);
	});

	test("counts an older one again behind the answer, once", async () => {
		const { read, state } = counter(LARGE_COUNT);
		await read();
		state.count += 5;
		state.now += FRESH_MS;
		expect(await Promise.all([read(), read()])).toEqual([
			LARGE_COUNT,
			LARGE_COUNT,
		]);
		await settle();
		expect(state.asked).toBe(2);
		expect(await read()).toBe(LARGE_COUNT + 5);
	});

	test("waits for a new count when the old one is too old", async () => {
		const { read, state } = counter(LARGE_COUNT);
		await read();
		state.count += 5;
		state.now += KEPT_MS;
		expect(await read()).toBe(LARGE_COUNT + 5);
	});

	test("keeps the old one when counting behind it fails", async () => {
		const { read, state } = counter(LARGE_COUNT);
		await read();
		state.fails = true;
		state.now += FRESH_MS;
		expect(await read()).toBe(LARGE_COUNT);
		await settle();
		expect(await read()).toBe(LARGE_COUNT);
		state.fails = false;
		state.count += 5;
		await settle();
		await read();
		await settle();
		expect(await read()).toBe(LARGE_COUNT + 5);
	});

	test("forgets one that became small", async () => {
		const { read, state } = counter(LARGE_COUNT);
		await read();
		state.count = 3;
		state.now += FRESH_MS;
		await read();
		await settle();
		expect(await read()).toBe(3);
	});
});
