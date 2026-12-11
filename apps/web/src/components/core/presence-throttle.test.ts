/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	claimPresenceBeat,
	MIN_BEAT_GAP_MS,
	presenceBeatDelay,
	STREAM_OPEN_GRACE_MS,
} from "./presence-throttle";

function memoryStore() {
	const map = new Map<string, string>();
	return {
		getItem: (k: string) => map.get(k) ?? null,
		setItem: (k: string, v: string) => {
			map.set(k, v);
		},
	};
}

describe("claimPresenceBeat", () => {
	test("one beat per gap across tabs / reloads sharing storage", () => {
		const store = memoryStore();
		const t = 1_700_000_000_000;
		expect(claimPresenceBeat(store, t)).toBe(true);
		expect(claimPresenceBeat(store, t + 5000)).toBe(false);
		expect(claimPresenceBeat(store, t + MIN_BEAT_GAP_MS)).toBe(true);
	});

	test("beats when storage is missing or throws", () => {
		expect(claimPresenceBeat(null)).toBe(true);
		const broken = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => undefined,
		};
		expect(claimPresenceBeat(broken)).toBe(true);
	});
});

describe("presenceBeatDelay", () => {
	test("no heartbeat while signed out", () => {
		expect(
			presenceBeatDelay(false, { scopes: [], status: "fallback" })
		).toBeNull();
	});

	test("no heartbeat while the live stream covers the user (it marks them present)", () => {
		expect(
			presenceBeatDelay(true, { scopes: ["public", "own"], status: "open" })
		).toBeNull();
	});

	test("the stream gets a moment to open before the first beat", () => {
		expect(presenceBeatDelay(true, { scopes: [], status: "connecting" })).toBe(
			STREAM_OPEN_GRACE_MS
		);
	});

	test("beats at once in fallback, and when the stream is open without the own scope", () => {
		expect(presenceBeatDelay(true, { scopes: [], status: "fallback" })).toBe(0);
		expect(
			presenceBeatDelay(true, { scopes: ["public"], status: "open" })
		).toBe(0);
	});
});
