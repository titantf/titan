/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	fallsBack,
	LIVE_STREAM_PATH,
	liveStreamUrl,
	parseHints,
	parseReady,
	retryDelay,
	STREAM_RETRY_AFTER_FALLBACK_MS,
	streamAge,
} from "./stream-protocol";

describe("live stream protocol", () => {
	test("the URL asks for web presence, and carries the resume cursor only when there is one", () => {
		expect(liveStreamUrl(null)).toBe(`${LIVE_STREAM_PATH}?presence=1`);
		expect(liveStreamUrl("")).toBe("/api/live?presence=1");
		expect(liveStreamUrl("1733-42")).toBe("/api/live?presence=1&live=1733-42");
		expect(liveStreamUrl("a b&c")).toBe("/api/live?presence=1&live=a+b%26c");
		// A page without a cursor tells its age instead.
		expect(liveStreamUrl(null, 840)).toBe("/api/live?presence=1&age=840");
		expect(liveStreamUrl("1733-42", 840)).toBe(
			"/api/live?presence=1&live=1733-42"
		);
		expect(streamAge(839.2)).toBe(840);
		expect(streamAge(60_000)).toBe(60_000);
		expect(streamAge(60_000.1)).toBeNull();
	});

	test("hints keep known topics and drop malformed entries", () => {
		expect(
			parseHints(
				JSON.stringify({
					hints: [
						{ topic: "servers" },
						{ id: "42", topic: "coinflips" },
						{ topic: "made-up" },
						{ id: 7, topic: "jackpot" },
						"servers",
						null,
					],
				})
			)
		).toEqual([
			{ topic: "servers" },
			{ id: "42", topic: "coinflips" },
			{ topic: "jackpot" },
		]);
		expect(parseHints("not json")).toBeNull();
		expect(parseHints(JSON.stringify({ hints: "servers" }))).toBeNull();
		expect(parseHints(undefined)).toBeNull();
	});

	test("ready needs its cursor, resumed flag and scopes", () => {
		expect(
			parseReady(
				JSON.stringify({
					live: "c1",
					resumed: true,
					scopes: ["public", "own", "root"],
				})
			)
		).toEqual({ live: "c1", resumed: true, scopes: ["public", "own"] });
		expect(parseReady(JSON.stringify({ live: "c1", scopes: [] }))).toBeNull();
		expect(parseReady("{")).toBeNull();
	});

	test("reconnects back off with jitter, then wait about a minute in fallback", () => {
		expect(fallsBack(2)).toBe(false);
		expect(fallsBack(3)).toBe(true);
		// Half to all of the step: 1 s, 2 s, then the fallback minute.
		expect(retryDelay(1, 0)).toBe(500);
		expect(retryDelay(1, 1)).toBe(1000);
		expect(retryDelay(2, 0.5)).toBe(1500);
		expect(retryDelay(3, 0)).toBe(STREAM_RETRY_AFTER_FALLBACK_MS / 2);
		expect(retryDelay(9, 0.999)).toBeLessThanOrEqual(
			STREAM_RETRY_AFTER_FALLBACK_MS
		);
	});
});
