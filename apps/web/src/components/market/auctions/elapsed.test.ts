/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { elapsedMs } from "./elapsed";

const START = { steady: 5000, wall: 1_700_000_000_000 };
const after = (steady: number, wall: number) => ({
	steady: START.steady + steady,
	wall: START.wall + wall,
});

describe("time since the server's last answer", () => {
	test("steps in whole seconds", () => {
		expect(elapsedMs(START, after(1012, 1012))).toBe(1000);
		expect(elapsedMs(START, after(1990, 1990))).toBe(2000);
	});

	test("the time a device slept counts, also when one clock stood still", () => {
		expect(elapsedMs(START, after(1000, 601_000))).toBe(601_000);
	});

	test("a clock that was set back does not turn the countdown back", () => {
		expect(elapsedMs(START, after(3000, -3_600_000))).toBe(3000);
	});
});
