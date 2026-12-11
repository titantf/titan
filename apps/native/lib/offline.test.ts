/// <reference types="bun" />
// native-offline-no-feedback: an uncached read paused offline must read as
// "offline", not as an empty list; a paused mutation is announced once.
import { describe, expect, test } from "bun:test";

import {
	isOfflineError,
	isOfflineWithoutData,
	OFFLINE_ERROR,
	readError,
	shouldAnnouncePaused,
} from "./offline";

describe("readError", () => {
	const failure = new Error("boom");

	test("paused without data is offline (TanStack: pending + paused)", () => {
		const state = {
			data: undefined,
			error: null,
			fetchStatus: "paused" as const,
		};
		expect(readError(state)).toBe(OFFLINE_ERROR);
		expect(isOfflineError(readError(state))).toBe(true);
		expect(isOfflineWithoutData(state)).toBe(true);
	});

	test("cached data hides errors and the offline state", () => {
		for (const fetchStatus of ["paused", "fetching", "idle"] as const) {
			const state = { data: { items: [] }, error: failure, fetchStatus };
			expect(readError(state)).toBeNull();
			expect(isOfflineWithoutData(state)).toBe(false);
		}
	});

	test("a real failure without data is passed through", () => {
		expect(
			readError({ data: undefined, error: failure, fetchStatus: "idle" })
		).toBe(failure);
		expect(
			readError({ data: undefined, error: null, fetchStatus: "fetching" })
		).toBeNull();
	});

	test("is stable across renders", () => {
		const state = {
			data: undefined,
			error: null,
			fetchStatus: "paused" as const,
		};
		expect(readError(state)).toBe(readError(state));
		expect(isOfflineError(failure)).toBe(false);
	});
});

describe("shouldAnnouncePaused", () => {
	test("once per attempt, only while paused", () => {
		const seen = new Set<string>();
		expect(shouldAnnouncePaused(false, "a", seen)).toBe(false);
		expect(shouldAnnouncePaused(true, undefined, seen)).toBe(false);
		expect(shouldAnnouncePaused(true, "a", seen)).toBe(true);
		expect(shouldAnnouncePaused(true, "a", seen)).toBe(false);
		expect(shouldAnnouncePaused(true, "b", seen)).toBe(true);
	});
});
