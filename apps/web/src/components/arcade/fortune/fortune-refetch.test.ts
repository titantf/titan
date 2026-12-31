/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { FarmQueryState } from "@/components/arcade/farm/farm-refetch";
import { ApiError } from "@/lib/api-client";
import { MAX_POLL_BACKOFF_MS } from "@/lib/query-policy";

import {
	askFortuneAgainIn,
	clockSeconds,
	secondsUntil,
} from "./fortune-refetch";

const answered: FarmQueryState = {
	error: null,
	failureCount: 0,
	isFetching: false,
	status: "success",
};

const failed = (
	failureCount: number,
	status: number,
	retryAfterMs?: number
): FarmQueryState => ({
	error: new ApiError(status, "X", "m", undefined, undefined, retryAfterMs),
	failureCount,
	isFetching: false,
	status: "error",
});

describe("when the game is asked again", () => {
	test("not without a countdown, while it runs or while an answer comes", () => {
		expect(askFortuneAgainIn(null, answered)).toBeNull();
		expect(askFortuneAgainIn(null, failed(1, 401))).toBeNull();
		expect(askFortuneAgainIn(1, answered)).toBeNull();
		expect(askFortuneAgainIn(0, { ...answered, isFetching: true })).toBeNull();
	});

	test("at once when a countdown runs out", () => {
		expect(askFortuneAgainIn(0, answered)).toBe(0);
	});

	test("after a failed refresh only after a pause (#4619)", () => {
		expect(askFortuneAgainIn(0, failed(1, 401))).toBe(30_000);
		expect(askFortuneAgainIn(0, failed(3, 503))).toBe(MAX_POLL_BACKOFF_MS);
		expect(askFortuneAgainIn(0, failed(1, 503, 90_000))).toBe(90_000);
	});
});

test("the day never ends before 00:00 UTC (#4619)", () => {
	const midnight = "2026-12-08T00:00:00.000Z";
	expect(secondsUntil(midnight, "2026-12-07T23:59:59.600Z")).toBe(1);
	expect(secondsUntil(midnight, "2026-12-07T23:59:00.000Z")).toBe(60);
	expect(secondsUntil(midnight, "2026-12-08T00:00:00.200Z")).toBe(0);
});

test("the countdowns stand still while the reels roll (#6146)", () => {
	const nextIn = 540;
	const left = (held: { elapsed: number } | null, elapsed: number) =>
		nextIn - clockSeconds(held, elapsed);
	expect(left(null, 240)).toBe(300);
	const spinning = { elapsed: 240 };
	expect(left(spinning, 241)).toBe(300);
	// The spin's answer came: the seconds since the last answer start again.
	expect(left(spinning, 0)).toBe(300);
});
