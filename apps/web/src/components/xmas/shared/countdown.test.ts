/// <reference types="bun" />
// The Christmas countdown: it runs by titan.tf's clock, and asks for the new
// day again until it is there (#6614).
import { afterEach, describe, expect, test } from "bun:test";

import { learnServerClock } from "@/lib/server-clock";

import { shouldAsk, timeLeft } from "./countdown";

const MINUTE = 60_000;

/** The server's clock is `ms` ahead of this device's. */
const serverAheadBy = (ms: number) =>
	learnServerClock(
		new Headers({ date: new Date(Date.now() + ms).toUTCString() }),
		true
	);

describe("the countdown to the next door", () => {
	afterEach(() => serverAheadBy(0));

	test("does not end early on a device that is 10 minutes fast", () => {
		serverAheadBy(-10 * MINUTE);
		expect(timeLeft(Date.now() - 5 * MINUTE)).toBeGreaterThan(4 * MINUTE);
	});

	test("does not end late on a device that is 10 minutes slow", () => {
		serverAheadBy(10 * MINUTE);
		expect(timeLeft(Date.now() + 5 * MINUTE)).toBeLessThan(0);
	});

	test("asks at zero, then every 15 seconds", () => {
		expect(shouldAsk(1, null)).toBe(false);
		expect(shouldAsk(0, null)).toBe(true);
		expect(shouldAsk(-1000, 1000)).toBe(false);
		expect(shouldAsk(-15_000, 15_000)).toBe(true);
		expect(shouldAsk(MINUTE, 20_000)).toBe(false);
	});
});
