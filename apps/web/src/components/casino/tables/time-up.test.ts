/// <reference types="bun" />
// A device with a fast clock does not keep a table locked (#6058).
import { afterEach, beforeEach, expect, jest, test } from "bun:test";

import { OFFSET_NOISE_MS, watchTimeUp } from "./time-up";

const HOUR = 3_600_000;

/** The lock of a table, told by one watch after the other. */
function lock() {
	const at = { over: false };
	let stop: (() => void) | undefined;
	return {
		at,
		watch: (left: number) => {
			stop?.();
			stop = watchTimeUp(left, (isOver) => {
				at.over = isOver;
			});
		},
	};
}

beforeEach(() => {
	jest.useFakeTimers();
});
afterEach(() => {
	jest.useRealTimers();
});

test("locks when the time is up", () => {
	const table = lock();
	table.watch(4000);
	jest.advanceTimersByTime(3999);
	expect(table.at.over).toBe(false);
	jest.advanceTimersByTime(1);
	expect(table.at.over).toBe(true);
});

test("opens again when the clock of the server shows time left", () => {
	const table = lock();
	table.watch(600_000 - HOUR);
	jest.advanceTimersByTime(1);
	expect(table.at.over).toBe(true);
	table.watch(600_000);
	expect(table.at.over).toBe(false);
	jest.advanceTimersByTime(600_000);
	expect(table.at.over).toBe(true);
});

test("stays locked when the next answer is only a little off", () => {
	const table = lock();
	table.watch(0);
	jest.advanceTimersByTime(1);
	table.watch(OFFSET_NOISE_MS);
	expect(table.at.over).toBe(true);
});
