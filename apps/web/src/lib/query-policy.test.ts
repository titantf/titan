/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";
import { LIVE_SAFETY_POLL_MS } from "@hype/contracts/live";

import {
	COINFLIP_LOBBY_KEY,
	coinflipDetailKey,
	ME_QUERY_KEY,
} from "@/lib/live/query-keys";
import { INITIAL_LIVE_STATE, setLiveState } from "@/lib/live/status-store";

import { ApiError, RequestTimeoutError } from "./api-client";
import {
	ECONOMY_QUERY_KEYS,
	livePoll,
	MAX_POLL_BACKOFF_MS,
	mutationErrorEffects,
	pollInterval,
	queryRetryDelay,
	shouldRetryQuery,
} from "./query-policy";

const api = (status: number, code: string, retryAfterMs?: number) =>
	new ApiError(status, code, "m", undefined, undefined, retryAfterMs);

describe("query retries", () => {
	test("network errors and 5xx retry twice; 4xx and 429 never", () => {
		expect(shouldRetryQuery(0, new TypeError("offline"))).toBe(true);
		expect(shouldRetryQuery(1, api(503, "DATABASE_UNAVAILABLE"))).toBe(true);
		expect(shouldRetryQuery(2, api(503, "DATABASE_UNAVAILABLE"))).toBe(false);
		expect(shouldRetryQuery(0, api(404, "NOT_FOUND"))).toBe(false);
		expect(shouldRetryQuery(0, api(429, "RATE_LIMITED"))).toBe(false);
		// A long Retry-After is not worth an automatic retry.
		expect(shouldRetryQuery(0, api(503, "SEARCH_BUSY", 30_000))).toBe(false);
	});

	test("a proxy's 502/504 (a deploy) retries five times, about 31 s", () => {
		expect(shouldRetryQuery(2, api(502, "HTTP_502"))).toBe(true);
		expect(shouldRetryQuery(4, api(504, "HTTP_504"))).toBe(true);
		expect(shouldRetryQuery(5, api(502, "HTTP_502"))).toBe(false);
		const waited = [0, 1, 2, 3, 4]
			.map((n) => queryRetryDelay(n, api(502, "HTTP_502")))
			.reduce((a, b) => a + b, 0);
		expect(waited).toBe(31_000);
	});

	test("the retry delay honours Retry-After", () => {
		expect(queryRetryDelay(0, new TypeError("x"))).toBe(1000);
		expect(queryRetryDelay(0, api(503, "OUTCOME_UNKNOWN", 2000))).toBe(2000);
	});
});

describe("polling", () => {
	const healthy = { error: null, fetchFailureCount: 0, status: "success" };

	test("healthy polls keep their interval; failures back off and honour Retry-After", () => {
		// frontend-poll-retry-amplification: 3 s polls used to add 1 s + 2 s
		// retries during an outage (fail, +1 s, +2 s, +3 s…).
		expect(pollInterval(3000, healthy)).toBe(3000);
		const failing = (count: number, error: unknown = api(502, "HTTP_502")) => ({
			error,
			fetchFailureCount: count,
			status: "error",
		});
		expect(pollInterval(3000, failing(1))).toBe(6000);
		expect(pollInterval(3000, failing(2))).toBe(12_000);
		expect(pollInterval(3000, failing(10))).toBe(MAX_POLL_BACKOFF_MS);
		expect(pollInterval(3000, failing(1, api(503, "X", 20_000)))).toBe(20_000);
		expect(pollInterval(false, failing(1))).toBe(false);
		// Back-off never polls sooner than the healthy interval.
		expect(pollInterval(120_000, failing(1))).toBe(120_000);
	});
});

describe("livePoll", () => {
	afterEach(() => setLiveState(INITIAL_LIVE_STATE));

	test("derives the interval from the data and backs off while not live", () => {
		const interval = livePoll<{ ended: boolean }>((d) =>
			d?.ended ? false : 3000
		);
		const query = (data: { ended: boolean } | undefined, failures = 0) => ({
			queryKey: coinflipDetailKey(7),
			state: {
				data,
				error: null,
				fetchFailureCount: failures,
				status: failures ? "error" : "success",
			},
		});
		expect(interval(query({ ended: false }))).toBe(3000);
		expect(interval(query({ ended: false }, 1))).toBe(6000);
		expect(interval(query({ ended: true }))).toBe(false);
	});

	test("keeps only the safety poll while the stream delivers the key's scope", () => {
		const healthy = {
			data: undefined,
			error: null,
			fetchFailureCount: 0,
			status: "success",
		};
		const lobby = livePoll(3000);
		const me = livePoll(60_000);
		const lobbyQuery = { queryKey: COINFLIP_LOBBY_KEY, state: healthy };
		const meQuery = { queryKey: ME_QUERY_KEY, state: healthy };
		expect(lobby(lobbyQuery)).toBe(3000);

		setLiveState({ scopes: ["public"], status: "open" });
		expect(lobby(lobbyQuery)).toBe(LIVE_SAFETY_POLL_MS);
		// `me` is an own topic: an anonymous connection does not carry it.
		expect(me(meQuery)).toBe(60_000);

		setLiveState({ scopes: ["public", "own"], status: "open" });
		expect(me(meQuery)).toBe(LIVE_SAFETY_POLL_MS);

		setLiveState({ scopes: ["public", "own"], status: "fallback" });
		expect(lobby(lobbyQuery)).toBe(3000);
		setLiveState({ scopes: ["public", "own"], status: "connecting" });
		expect(lobby(lobbyQuery)).toBe(3000);
	});

	test("a key no topic refreshes keeps polling", () => {
		setLiveState({ scopes: ["public", "own", "admin"], status: "open" });
		const interval = livePoll(5000);
		expect(
			interval({
				queryKey: ["not", "live"],
				state: {
					data: undefined,
					error: null,
					fetchFailureCount: 0,
					status: "success",
				},
			})
		).toBe(5000);
	});

	test("fast polled queries take the poll as their retry", async () => {
		const { readFileSync } = await import("node:fs");
		for (const file of [
			"casino/giveaways-lobby.tsx",
			"casino/lottery-game.tsx",
			"casino/giveaway-detail.tsx",
			"coinflip/coinflip-lobby.tsx",
			"coinflip/jackpot-view.tsx",
		]) {
			const source = readFileSync(
				new URL(`../components/${file}`, import.meta.url),
				"utf8"
			);
			expect(source).toContain("refetchInterval: livePoll");
			expect(source).toContain("retry: false");
		}
	});

	test("the home activity feed starts from the server render and backs off", async () => {
		// Perf review 17: without initialData every home view sent one
		// redundant request on mount, then polled every 15 s with no back-off.
		const { readFileSync } = await import("node:fs");
		const source = readFileSync(
			new URL("../components/core/activity-feed.tsx", import.meta.url),
			"utf8"
		);
		expect(source).toContain("initialData: { items: [] }");
		expect(source).toContain("refetchInterval: livePoll(15_000)");
		expect(source).toContain("retry: false");
	});
});

describe("after a failed mutation", () => {
	test("an unknown outcome refetches balances and lists", () => {
		// frontend-lost-ack-no-invalidation
		for (const error of [
			api(503, "OUTCOME_UNKNOWN"),
			api(409, "IDEMPOTENT_REPLAY_UNAVAILABLE"),
			api(409, "IN_PROGRESS"),
			api(500, "HTTP_500"),
			new TypeError("Failed to fetch"),
			new RequestTimeoutError(20_000),
		]) {
			const effects = mutationErrorEffects(error);
			expect(effects.invalidate).toBe(ECONOMY_QUERY_KEYS);
			expect(effects.refreshPage).toBe(true);
		}
		expect(ECONOMY_QUERY_KEYS[0]).toEqual([...ME_QUERY_KEY]);
	});

	test("a definite answer changes nothing; a self-refreshing mutation is left alone", () => {
		expect(mutationErrorEffects(api(402, "INSUFFICIENT_FUNDS"))).toEqual({
			invalidate: [],
			refreshPage: false,
			signedOut: false,
		});
		expect(
			mutationErrorEffects(api(503, "OUTCOME_UNKNOWN"), { refreshed: true })
				.invalidate
		).toEqual([]);
	});

	test("401 means the session ended", () => {
		// frontend-session-expiry-shell-stale
		expect(mutationErrorEffects(api(401, "UNAUTHORIZED"))).toEqual({
			invalidate: [],
			refreshPage: false,
			signedOut: true,
		});
	});
});
