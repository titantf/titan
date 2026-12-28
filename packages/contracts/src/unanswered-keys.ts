/**
 * The Idempotency-Keys of mutations whose answer never came. The connection
 * drops after a press, the player sees an error and presses again: that is
 * the same attempt, so it goes out with the same key and the API replays the
 * first result instead of acting twice or refusing the second press.
 *
 * Only for callers that keep no key of their own, and only for POST and
 * DELETE: a PUT or PATCH says the state it wants, so sending it again is safe
 * and an old answer to it could be out of date.
 *
 * A key is forgotten when the attempt gets an answer, when another change in
 * the same part of the API succeeds (join, leave, join again is a new join),
 * and after ten minutes.
 */
import { attemptFinished } from "./http-client";
import { newIdempotencyKey } from "./idempotency";

const KEEP_MS = 10 * 60_000;
const REPEATABLE = new Set(["DELETE", "POST"]);
const QUERY = /[?#].*$/;

interface Unanswered {
	area: string;
	at: number;
	key: string;
}

/**
 * The part of the API a path belongs to: `/api/party` of
 * `/api/party/3/join`. `/api/core` holds unrelated things (the presence
 * heartbeat, ban appeals), so there it is one step longer.
 */
export function apiArea(path: string): string {
	const steps = path.replace(QUERY, "").split("/");
	return steps.slice(0, steps[2] === "core" ? 4 : 3).join("/");
}

export interface UnansweredKeys {
	/**
	 * Runs one attempt of a mutation. `flight` is its `mutationFlightKey`, or
	 * null when it brings its own key or can not be compared; such an attempt
	 * gets no key here, but its success still counts as a change.
	 */
	run: <T>(
		request: { flight: string | null; method: string; path: string },
		send: (key?: string) => Promise<T>
	) => Promise<T>;
	/** Keys remembered now (tests, diagnostics). */
	size: () => number;
}

/** One store of unanswered attempts (one per API client). */
export function createUnansweredKeys(
	now: () => number = Date.now
): UnansweredKeys {
	const unanswered = new Map<string, Unanswered>();
	const keyOf = (flight: string): string => {
		const known = unanswered.get(flight);
		return known && now() - known.at < KEEP_MS
			? known.key
			: newIdempotencyKey();
	};
	const forgetWhere = (over: (entry: Unanswered) => boolean) => {
		for (const [flight, entry] of unanswered) {
			if (over(entry)) {
				unanswered.delete(flight);
			}
		}
	};
	return {
		run: async (request, send) => {
			const area = apiArea(request.path);
			const flight = REPEATABLE.has(request.method.toUpperCase())
				? request.flight
				: null;
			const key = flight === null ? undefined : keyOf(flight);
			try {
				const result = await send(key);
				forgetWhere((entry) => entry.area === area);
				return result;
			} catch (error) {
				forgetWhere((entry) => now() - entry.at >= KEEP_MS);
				if (flight !== null && key !== undefined) {
					if (attemptFinished(error)) {
						unanswered.delete(flight);
					} else {
						unanswered.set(flight, { area, at: now(), key });
					}
				}
				throw error;
			}
		},
		size: () => unanswered.size,
	};
}
