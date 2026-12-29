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
		const paused = { isPaused: true, online: false };
		const running = { isPaused: false, online: false };
		expect(shouldAnnouncePaused(running, "a", seen)).toBe(false);
		expect(shouldAnnouncePaused(paused, undefined, seen)).toBe(false);
		expect(shouldAnnouncePaused(paused, "a", seen)).toBe(true);
		expect(shouldAnnouncePaused(paused, "a", seen)).toBe(false);
		expect(shouldAnnouncePaused(paused, "b", seen)).toBe(true);
	});

	test("not while online, where it only waits for an earlier one", () => {
		const seen = new Set<string>();
		const waiting = { isPaused: true, online: true };
		expect(shouldAnnouncePaused(waiting, "a", seen)).toBe(false);
		// The connection is lost before its turn: now it is queued.
		expect(shouldAnnouncePaused({ ...waiting, online: false }, "a", seen)).toBe(
			true
		);
	});
});
