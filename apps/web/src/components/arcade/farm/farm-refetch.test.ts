/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { ApiError } from "@/lib/api-client";
import { MAX_POLL_BACKOFF_MS } from "@/lib/query-policy";

import {
	askFarmAgainIn,
	type FarmQueryState,
	farmChangesIn,
} from "./farm-refetch";

/** A farm answered ten minutes before the new UTC day. */
const farm = (
	nextDripInSeconds: number | null,
	serverTime = "2026-12-07T23:50:00.000Z"
) => ({
	checkIn: { done: true, nextAt: "2026-12-08T00:00:00.000Z" },
	nextDripInSeconds,
	serverTime,
});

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

describe("when the farm changes by itself", () => {
	test("at the next drip, counted down to 0 and never below", () => {
		expect(farmChangesIn(farm(20), 0)).toBe(20);
		expect(farmChangesIn(farm(20), 15)).toBe(5);
		expect(farmChangesIn(farm(20), 90)).toBe(0);
	});

	test("with a full tank at 00:00 UTC, when the check-in opens (#4592)", () => {
		expect(farmChangesIn(farm(null), 0)).toBe(600);
		expect(farmChangesIn(farm(null), 599)).toBe(1);
		expect(farmChangesIn(farm(null), 600)).toBe(0);
	});

	test("at 00:00 UTC when the next drip comes later", () => {
		expect(farmChangesIn(farm(900), 0)).toBe(600);
	});

	test("never before the new day began", () => {
		expect(farmChangesIn(farm(null, "2026-12-07T23:59:58.500Z"), 0)).toBe(2);
	});
});

describe("when the farm is asked again", () => {
	test("not while the clock runs or an answer is on its way", () => {
		expect(askFarmAgainIn(1, answered)).toBeNull();
		expect(askFarmAgainIn(1, failed(1, 401))).toBeNull();
		expect(askFarmAgainIn(0, { ...answered, isFetching: true })).toBeNull();
	});

	test("at once when the clock runs out", () => {
		expect(askFarmAgainIn(0, answered)).toBe(0);
	});

	test("after a failed refresh only after a pause (#4591)", () => {
		expect(askFarmAgainIn(0, failed(1, 401))).toBe(30_000);
		expect(askFarmAgainIn(0, failed(3, 503))).toBe(MAX_POLL_BACKOFF_MS);
	});

	test("never sooner than the server asked for", () => {
		expect(askFarmAgainIn(0, failed(1, 503, 90_000))).toBe(90_000);
	});
});
