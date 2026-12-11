// One game action, sent again with the same Idempotency-Key until the server
// gives a real answer. Every Fort Fortune route is idempotent, so a retry
// with the same key replays the first result (the same crate, the same reels)
// instead of acting twice. A slow server therefore still ends in the result
// the player paid for, not in "try again" over a move that already happened.
//
// A try is repeated only while a retry can still succeed: no answer (network
// error or timeout), a 5xx, 408/425/429 or `IN_PROGRESS`. A refusal such as
// "not enough coins" ends the action at once (see `attemptFinished`).
import {
	ApiError,
	attemptFinished,
	newIdempotencyKey,
	outcomeUncertain,
} from "@/lib/api-client";

/** Tries after the first one. */
export const REPLAY_RETRIES = 2;
/** Wait before each retry; the last value repeats. */
export const REPLAY_BACKOFF_MS = [1000, 3000] as const;
/** Longest Retry-After the game waits for between two tries. */
export const REPLAY_MAX_WAIT_MS = 10_000;

export interface ReplayOptions {
	newKey?: () => string;
	retries?: number;
	sleep?: (ms: number) => Promise<void>;
}

const wait = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/** How long to wait before retry number `retry` (from 0). */
export function replayDelay(error: unknown, retry: number): number {
	if (error instanceof ApiError && error.retryAfterMs !== undefined) {
		return Math.min(error.retryAfterMs, REPLAY_MAX_WAIT_MS);
	}
	return REPLAY_BACKOFF_MS[Math.min(retry, REPLAY_BACKOFF_MS.length - 1)];
}

/** Sends `send` with one key, and again with that key while a retry can still succeed. */
export function withReplay<R>(
	send: (idempotencyKey: string) => Promise<R>,
	{
		newKey = newIdempotencyKey,
		retries = REPLAY_RETRIES,
		sleep = wait,
	}: ReplayOptions = {}
): Promise<R> {
	const key = newKey();
	const attempt = async (retry: number): Promise<R> => {
		try {
			return await send(key);
		} catch (error) {
			if (retry >= retries || attemptFinished(error)) {
				throw error;
			}
			await sleep(replayDelay(error, retry));
			return attempt(retry + 1);
		}
	};
	return attempt(0);
}

export const UNANSWERED_TEXT =
	"The game did not answer in time. Your map is refreshed, so check it before you try again.";

/**
 * What the player reads when an action failed after every retry: the
 * server's own refusal, or, when no real answer came (the move may have gone
 * through), a note that the map was fetched again.
 */
export const replayFailureText = (error: unknown): string =>
	error instanceof ApiError && !outcomeUncertain(error)
		? error.message
		: UNANSWERED_TEXT;
