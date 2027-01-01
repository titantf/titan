/// <reference types="bun" />
import { afterEach, describe, expect, test } from "bun:test";
import { LIVE_SAFETY_POLL_MS } from "@hype/contracts/live";
import { ApiError, RequestTimeoutError } from "@/lib/api-client";
import { setPollsResting } from "@/lib/calm-poll";
import {
	COINFLIP_LOBBY_KEY,
	coinflipDetailKey,
	ME_QUERY_KEY,
} from "@/lib/live/query-keys";
import { INITIAL_LIVE_STATE, setLiveState } from "@/lib/live/status-store";
import {
	ECONOMY_QUERY_KEYS,
	livePoll,
	MAX_POLL_BACKOFF_MS,
	mutationErrorEffects,
	pollInterval,
	queryRetryDelay,
	retryLostConnection,
	retryUpTo,
	shouldRetryQuery,
} from "@/lib/query-policy";

const api = (status: number, code: string, retryAfterMs?: number) =>
	new ApiError(status, code, "m", undefined, undefined, retryAfterMs);

describe("query retries", () => {
	test("network errors and 5xx retry twice; 4xx never", () => {
		expect(shouldRetryQuery(0, new TypeError("offline"))).toBe(true);
		expect(shouldRetryQuery(1, api(503, "DATABASE_UNAVAILABLE"))).toBe(true);
		expect(shouldRetryQuery(2, api(503, "DATABASE_UNAVAILABLE"))).toBe(false);
		expect(shouldRetryQuery(0, api(404, "NOT_FOUND"))).toBe(false);
		// The API already waited 15 s for this one.
		expect(shouldRetryQuery(0, api(503, "READ_TIMEOUT", 5000))).toBe(false);
		// A long Retry-After is not worth an automatic retry.
		expect(shouldRetryQuery(0, api(503, "SEARCH_BUSY", 30_000))).toBe(false);
	});

	test("a read the browser gave up on is not tried again (#3477)", () => {
		const late = new RequestTimeoutError(20_000);
		expect(shouldRetryQuery(0, late)).toBe(false);
		expect(retryUpTo(1)(0, late)).toBe(false);
		expect(retryLostConnection(0, late)).toBe(false);
	});

	test("fewer retries, and only for a lost connection", () => {
		const lost = new TypeError("offline");
		expect(retryUpTo(1)(0, lost)).toBe(true);
		expect(retryUpTo(1)(1, lost)).toBe(false);
		expect(retryUpTo(1)(0, api(404, "NOT_FOUND"))).toBe(false);
		expect(retryLostConnection(1, lost)).toBe(true);
		expect(retryLostConnection(2, lost)).toBe(false);
		expect(retryLostConnection(0, api(500, "INTERNAL"))).toBe(false);
	});

	test("a refused read (429) tries again after the wait, twice", () => {
		// The edge's answer: not the API's JSON, blocked for 10 s.
		const edge = api(429, "HTTP_429", 10_000);
		expect(shouldRetryQuery(0, edge)).toBe(true);
		expect(shouldRetryQuery(1, edge)).toBe(true);
		expect(shouldRetryQuery(2, edge)).toBe(false);
		expect(queryRetryDelay(0, edge)).toBe(10_000);
		// The API's own limit with a short rest of its window.
		expect(queryRetryDelay(0, api(429, "RATE_LIMITED", 3000))).toBe(3000);
		// No wait sent: never sooner than the edge's block.
		expect(shouldRetryQuery(0, api(429, "HTTP_429"))).toBe(true);
		expect(queryRetryDelay(0, api(429, "HTTP_429"))).toBe(10_000);
		// "Slow down" for a minute is left to the next poll or the player.
		expect(shouldRetryQuery(0, api(429, "RATE_LIMITED", 60_000))).toBe(false);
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

	test("an API that hangs is asked no more often than when the proxy ended the read", () => {
		const limit = 20_000;
		const late = {
			error: new RequestTimeoutError(limit),
			fetchFailureCount: 1,
			status: "error",
		};
		// 60 s until the proxy's answer, then 6 s; now 20 s and the rest of it.
		expect(limit + (pollInterval(3000, late) || 0)).toBe(60_000 + 6000);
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

	test("an outage is asked less and less, until an answer comes (#1459)", () => {
		// The state as TanStack leaves it with `retry: false`: every question
		// sets fetchFailureCount back, so an error always has 1.
		const query = {
			queryKey: ["not", "live"],
			state: {
				data: null,
				dataUpdateCount: 4,
				error: null as unknown,
				errorUpdateCount: 2,
				fetchFailureCount: 0,
				status: "success",
			},
		};
		const fail = () => {
			query.state = {
				...query.state,
				error: api(503, "DATABASE_UNAVAILABLE"),
				errorUpdateCount: query.state.errorUpdateCount + 1,
				fetchFailureCount: 1,
				status: "error",
			};
		};
		const waits: (number | false)[] = [];
		for (let i = 0; i < 6; i += 1) {
			fail();
			// A new function on every render: the count is the query's own.
			waits.push(livePoll(3000)(query));
			// The next question is on its way: nothing is counted twice.
			query.state = { ...query.state, fetchFailureCount: 0 };
			expect(livePoll(3000)(query)).toBe(waits.at(-1) as number);
		}
		expect(waits).toEqual([
			6000,
			12_000,
			24_000,
			48_000,
			MAX_POLL_BACKOFF_MS,
			MAX_POLL_BACKOFF_MS,
		]);
		query.state = {
			...query.state,
			dataUpdateCount: 5,
			error: null,
			status: "success",
		};
		expect(livePoll(3000)(query)).toBe(3000);
		fail();
		expect(livePoll(3000)(query)).toBe(6000);
	});

	test("a place the server gives up is still asked for in a long outage", () => {
		const query = {
			queryKey: ["not", "live"],
			state: {
				data: undefined,
				dataUpdateCount: 1,
				error: api(503, "DATABASE_UNAVAILABLE"),
				errorUpdateCount: 1,
				fetchFailureCount: 1,
				status: "error",
			},
		};
		const queue = livePoll(5000, { unseen: 5000 });
		const party = livePoll(5000, { unseen: 30_000 });
		expect(queue(query)).toBe(10_000);
		expect(party(query)).toBe(10_000);
		query.state = { ...query.state, errorUpdateCount: 9 };
		expect(queue(query)).toBe(10_000);
		expect(party(query)).toBe(30_000);
		// The server's own wait still counts.
		query.state = { ...query.state, error: api(429, "RATE_LIMITED", 45_000) };
		expect(queue(query)).toBe(45_000);
		expect(party(query)).toBe(45_000);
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

	test("a failed read is asked again soon while the stream is open (#6854)", () => {
		setLiveState({ scopes: ["public"], status: "open" });
		const lobby = livePoll(3000);
		const wait = (error: unknown) =>
			lobby({
				queryKey: COINFLIP_LOBBY_KEY,
				state: {
					data: undefined,
					error,
					fetchFailureCount: error ? 1 : 0,
					status: error ? "error" : "success",
				},
			});
		expect(wait(api(503, "DATABASE_UNAVAILABLE"))).toBe(6000);
		expect(wait(new TypeError("offline"))).toBe(6000);
		// The edge's block lasts 10 s.
		expect(wait(api(429, "HTTP_429", 10_000))).toBe(10_000);
		// A cancelled flip is gone for good.
		expect(wait(api(404, "NOT_FOUND"))).toBe(LIVE_SAFETY_POLL_MS);
		expect(wait(null)).toBe(LIVE_SAFETY_POLL_MS);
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

	test("low performance mode asks for counters a third as often (#1646)", () => {
		setLiveState({ scopes: [], status: "fallback" });
		const query = {
			queryKey: ["not", "live"],
			state: {
				data: undefined,
				error: null,
				fetchFailureCount: 0,
				status: "success",
			},
		};
		const had = Object.getOwnPropertyDescriptor(globalThis, "document");
		Object.defineProperty(globalThis, "document", {
			configurable: true,
			value: { documentElement: { hasAttribute: () => true } },
		});
		try {
			expect(livePoll(15_000)(query)).toBe(45_000);
			// A running game keeps its pace.
			expect(livePoll(3000)(query)).toBe(3000);
			// A poll that follows a countdown slows itself.
			expect(livePoll(15_000, { paced: true })(query)).toBe(15_000);
		} finally {
			if (had) {
				Object.defineProperty(globalThis, "document", had);
			} else {
				Reflect.deleteProperty(globalThis, "document");
			}
		}
		expect(livePoll(15_000)(query)).toBe(15_000);
	});

	test("polls rest while nobody sees the launcher, a kept place does not (#2202)", () => {
		setLiveState({ scopes: [], status: "fallback" });
		const query = {
			queryKey: ["not", "live"],
			state: {
				data: undefined,
				error: null,
				fetchFailureCount: 0,
				status: "success",
			},
		};
		setPollsResting(true);
		try {
			expect(livePoll(5000)(query)).toBe(false);
			expect(livePoll(5000, { unseen: 30_000 })(query)).toBe(30_000);
			// Nothing to keep: no question, seen or not.
			expect(livePoll(false, { unseen: 30_000 })(query)).toBe(false);
		} finally {
			setPollsResting(false);
		}
		expect(livePoll(5000, { unseen: 30_000 })(query)).toBe(5000);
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

describe("the chat poll while its stream is down", () => {
	test("fails when the read fails, and goes on in a hidden tab", async () => {
		// Its reads used to swallow every error, so an outage was asked every 3 s.
		const { readFileSync } = await import("node:fs");
		const source = readFileSync(
			new URL("../components/chat/use-channel-feed.ts", import.meta.url),
			"utf8"
		);
		const poll = source.slice(source.indexOf('status === "fallback"'));
		expect(poll).toContain("await readGap();");
		expect(poll).toContain("refetchInterval: livePoll(");
		expect(poll).toContain("refetchIntervalInBackground: true");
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
