/**
 * TanStack Query policy of the web client: retries, polling (live-aware,
 * with back-off) and what the cache must do after a failed request. Pure
 * (bun-tested); wired in `components/providers.tsx`.
 */
import { LIVE_SAFETY_POLL_MS } from "@hype/contracts/live";
import { READ_TIMEOUT_CODE } from "@hype/contracts/read-limits";
import type { QueryKey } from "@tanstack/react-query";

import {
	ApiError,
	isUnauthorized,
	outcomeUncertain,
	RequestTimeoutError,
} from "@/lib/api-client";
import { calmer, pollsRest } from "@/lib/calm-poll";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { getLiveState } from "@/lib/live/status-store";
import { liveCoversKey } from "@/lib/live/topics";

/** Queries whose numbers an economy mutation can change. */
export const ECONOMY_QUERY_KEYS: readonly QueryKey[] = [
	ME_QUERY_KEY,
	["commerce"],
	["inventory"],
	["market"],
];

const MAX_QUERY_RETRIES = 2;
/**
 * A 502 or 504 comes from the proxy, never from the API: the site is being
 * switched to a new version (about 20 s) or restarted. Five retries wait
 * 1 + 2 + 4 + 8 + 16 = 31 s, long enough to ride out a deploy.
 */
const MAX_GATEWAY_RETRIES = 5;
const GATEWAY_STATUSES: ReadonlySet<number> = new Set([502, 504]);
/** An automatic retry waits at most this long; a longer Retry-After is left to the next poll / the user. */
const MAX_AUTO_RETRY_WAIT_MS = 10_000;
/**
 * Too many reads from one address in a few seconds (#1577). The edge in front
 * of the site refuses for 10 s, so that is the wait when none was sent.
 */
const TOO_MANY_REQUESTS = 429;
const REFUSED_WAIT_MS = 10_000;
/** Polling never backs off further than this. */
export const MAX_POLL_BACKOFF_MS = 60_000;
/** The site's proxy gives up on a request the API does not answer after this. */
const PROXY_LIMIT_MS = 60_000;

/**
 * The browser gives up on an unanswered read sooner than the proxy does
 * (#3477), so the player gets the error sooner. The next poll still waits out
 * the rest: an API that hangs is not asked more often because of it.
 */
const restOfProxyLimit = (error: unknown): number =>
	error instanceof RequestTimeoutError
		? Math.max(PROXY_LIMIT_MS - error.timeoutMs, 0)
		: 0;

const retryAfterOf = (error: unknown): number | undefined =>
	error instanceof ApiError ? error.retryAfterMs : undefined;

/** A definite no of the API (any 4xx but 429): asking again changes nothing. */
const refused = (error: unknown): boolean =>
	error instanceof ApiError &&
	error.status < 500 &&
	error.status !== TOO_MANY_REQUESTS;

/**
 * Reads retry network errors and 5xx twice, and a proxy's 502/504 five
 * times (a deploy). A 429 is read again after its wait, like the phone app
 * does. Every other 4xx is final, and so is any answer whose Retry-After is
 * longer than a retry would wait. A read that the API (READ_TIMEOUT) or the
 * browser gave up on has taken 15 to 20 s already: the player gets the error,
 * not two more waits.
 */
export function shouldRetryQuery(failureCount: number, error: unknown) {
	const gateway =
		error instanceof ApiError && GATEWAY_STATUSES.has(error.status);
	if (failureCount >= (gateway ? MAX_GATEWAY_RETRIES : MAX_QUERY_RETRIES)) {
		return false;
	}
	if (refused(error)) {
		return false;
	}
	if (
		error instanceof RequestTimeoutError ||
		(error instanceof ApiError && error.code === READ_TIMEOUT_CODE)
	) {
		return false;
	}
	return (retryAfterOf(error) ?? 0) <= MAX_AUTO_RETRY_WAIT_MS;
}

/** {@link shouldRetryQuery} with at most `times` retries. */
export const retryUpTo =
	(times: number) =>
	(failureCount: number, error: unknown): boolean =>
		failureCount < times && shouldRetryQuery(failureCount, error);

/**
 * For a read whose every answer is final, an error too: only a lost connection
 * is tried again, and not one the browser already waited 20 s for.
 */
export const retryLostConnection = (
	failureCount: number,
	error: unknown
): boolean =>
	failureCount < MAX_QUERY_RETRIES &&
	!(error instanceof ApiError || error instanceof RequestTimeoutError);

/** TanStack's back-off (1 s, 2 s, 4 s… ≤ 30 s), never sooner than Retry-After. */
export function queryRetryDelay(attempt: number, error: unknown): number {
	const tooMany =
		error instanceof ApiError && error.status === TOO_MANY_REQUESTS;
	return Math.max(
		Math.min(1000 * 2 ** attempt, 30_000),
		retryAfterOf(error) ?? (tooMany ? REFUSED_WAIT_MS : 0)
	);
}

/**
 * Interval until the next poll: `base` while the query is healthy; after
 * failures it doubles per consecutive failure (≤ 60 s, never below `base`)
 * and honours the server's Retry-After, so an outage gets fewer requests,
 * not more. An unanswered read counts as if the proxy had ended it.
 */
export function pollInterval(
	base: number | false,
	state: { error: unknown; fetchFailureCount: number; status: string }
): number | false {
	if (base === false) {
		return false;
	}
	if (state.status !== "error" && state.fetchFailureCount === 0) {
		return base;
	}
	const failures = Math.max(state.fetchFailureCount, 1);
	const backoff = Math.min(
		base * 2 ** failures,
		Math.max(MAX_POLL_BACKOFF_MS, base)
	);
	return (
		Math.max(backoff, retryAfterOf(state.error) ?? 0) +
		restOfProxyLimit(state.error)
	);
}

/** What TanStack passes to a `refetchInterval` function (the parts read here). */
export interface PolledQuery<TData> {
	queryKey: QueryKey;
	state: {
		data: TData | undefined;
		/** How many answers, and how many errors, it has had in all. */
		dataUpdateCount?: number;
		error: unknown;
		errorUpdateCount?: number;
		fetchFailureCount: number;
		status: string;
	};
}

/** Per query: the errors it had before the ones in a row it has now. */
const errorsBefore = new WeakMap<object, { answers: number; errors: number }>();

/**
 * Failures in a row, over all questions since the last answer. TanStack's
 * `fetchFailureCount` starts again at 0 with every question, so with
 * `retry: false` it never gets past 1 and the poll would stay at twice its
 * interval through a whole outage.
 */
function failuresInARow(query: PolledQuery<unknown>): number {
	const {
		dataUpdateCount: answers = 0,
		errorUpdateCount: errors = 0,
		fetchFailureCount,
		status,
	} = query.state;
	if (status !== "error") {
		return fetchFailureCount;
	}
	let before = errorsBefore.get(query);
	// An answer came in between, or the query was reset: count anew.
	if (!before || before.answers !== answers || before.errors >= errors) {
		before = { answers, errors: errors - 1 };
		errorsBefore.set(query, before);
	}
	return Math.max(fetchFailureCount, errors - before.errors);
}

/**
 * `refetchInterval` of a query that live hints keep fresh (its key is in the
 * topic table, `lib/live/topics.ts`). While the live stream delivers the
 * key's topic, only the slow safety poll (`LIVE_SAFETY_POLL_MS`) runs; while
 * it does not (connecting, fallback, a scope this connection lacks) the query
 * polls every `base` and backs off on failures (see {@link pollInterval}).
 * So does a query whose last read failed while the stream is fine: no second
 * hint comes for what it missed. A definite no (404) keeps the safety poll.
 * Pair it with `retry: false` where `base` is short: the poll is the retry,
 * so an outage gets no 1 s / 2 s retries stacked on a 3 s interval. `base`
 * may depend on the data (e.g. stop once a round ended, live or not). The
 * live layer refetches these queries when the stream drops, so the new
 * interval applies at once (`lib/live/cache-sync.ts`). Low performance mode
 * asks less often ({@link calmer}); with `paced`, `base` does that itself, for
 * a poll that must not be late for the end of a countdown. Titan Desktop
 * rests its polls while nobody can see it; with `unseen` the query is still
 * asked that often, for a place the server gives up when the player goes silent.
 * A long outage does not make such a poll slower than `unseen` either.
 */
export function livePoll<TData>(
	base: number | false | ((data: TData | undefined) => number | false),
	{
		paced = false,
		unseen = false,
	}: { paced?: boolean; unseen?: number | false } = {}
) {
	return (query: PolledQuery<TData>): number | false => {
		const interval = typeof base === "function" ? base(query.state.data) : base;
		if (interval === false) {
			return false;
		}
		if (pollsRest()) {
			return pollInterval(unseen, query.state);
		}
		const missed =
			query.state.status === "error" && !refused(query.state.error);
		if (!missed && liveCoversKey(getLiveState(), query.queryKey)) {
			return (
				Math.max(
					calmer(LIVE_SAFETY_POLL_MS),
					retryAfterOf(query.state.error) ?? 0
				) + restOfProxyLimit(query.state.error)
			);
		}
		const pace = paced ? interval : calmer(interval);
		const wait = pollInterval(pace, {
			...query.state,
			fetchFailureCount: failuresInARow(query),
		});
		if (wait === false || unseen === false) {
			return wait;
		}
		// Never sooner than after a single failure, which honours Retry-After.
		const once = pollInterval(pace, query.state) || 0;
		return Math.min(wait, Math.max(unseen, once));
	};
}

/** What the cache and the page must do after a failed request. */
export interface ErrorEffects {
	/** Query keys to refetch (balances and lists may have changed). */
	invalidate: readonly QueryKey[];
	/** Re-render server components (lists rendered on the server). */
	refreshPage: boolean;
	/** The session ended: treat the viewer as signed out. */
	signedOut: boolean;
}

/**
 * After a mutation failed: a 401 means the session ended; an unknown
 * outcome (network error, timeout, `OUTCOME_UNKNOWN`, `IN_PROGRESS`,
 * `IDEMPOTENT_REPLAY_UNAVAILABLE`, a proxy's 5xx) means it may have gone
 * through, so balances and lists are refetched instead of waiting for a
 * live hint or the next `/viewer` poll. With `refreshed` set, the mutation
 * refreshed them itself.
 */
export function mutationErrorEffects(
	error: unknown,
	{ refreshed = false }: { refreshed?: boolean } = {}
): ErrorEffects {
	const signedOut = isUnauthorized(error);
	const uncertain = !(signedOut || refreshed) && outcomeUncertain(error);
	return {
		invalidate: uncertain ? ECONOMY_QUERY_KEYS : [],
		refreshPage: uncertain,
		signedOut,
	};
}
