// One request to GitHub's API, asked again when that can help: a spent rate
// limit that is over soon, a burst limit, a server error, a dropped connection
// or an answer GitHub could not finish (#2918). What is still wrong after that
// goes back to the caller, whose run ends before anything is written.
import { setTimeout as delay } from "node:timers/promises";

/** An answer whose text can be read. */
export type Answer = Pick<Response, "json">;
export type Wait = (ms: number, signal?: AbortSignal) => Promise<void>;
export const realWait: Wait = async (ms, signal) => {
	if (ms > 0) {
		await delay(ms, undefined, { signal });
	}
};

/** Longest wait for a rate limit before giving up until the next run. */
const MAX_WAIT_MS = 120_000;
/**
 * GitHub also limits bursts ("secondary rate limit") without saying for how
 * long. Its docs ask for a minute, then longer each time.
 */
const BURST_WAITS_MS = [60_000, 120_000] as const;
/** After a server error, a dropped connection or an unfinished answer. */
const FAULT_WAITS_MS = [5000, 30_000] as const;
const MAX_TRIES = 3;
const RATE_LIMIT_RE = /rate limit/i;

/** For the error text: the limit is spent, or nothing to add. */
export const limitNote = (res: Response): string =>
	res.headers.get("x-ratelimit-remaining") === "0" ? "rate limit reached" : "";

/**
 * How long to wait before the same request again, or null when asking again
 * does not help. `tries` = waits already made.
 */
async function waitAfter(
	res: Response,
	tries: number,
	unfinished?: (res: Answer) => Promise<boolean>
): Promise<number | null> {
	const fault = FAULT_WAITS_MS[tries] ?? null;
	if (res.status >= 500) {
		return fault;
	}
	if (res.ok && unfinished) {
		return (await unfinished(res.clone())) ? fault : null;
	}
	if (res.status !== 403 && res.status !== 429) {
		return null;
	}
	const retryAfter = Number(res.headers.get("retry-after") ?? 0) * 1000;
	if (retryAfter > 0) {
		return retryAfter;
	}
	if (res.headers.get("x-ratelimit-remaining") === "0") {
		const reset = Number(res.headers.get("x-ratelimit-reset") ?? 0) * 1000;
		return Math.max(reset - Date.now(), 1000);
	}
	const burst = RATE_LIMIT_RE.test(await res.clone().text());
	return burst ? (BURST_WAITS_MS[tries] ?? null) : null;
}

export interface AskOptions {
	signal?: AbortSignal;
	/** Whether a good answer (a copy of it) lacks a part and is worth another try. */
	unfinished?: (res: Answer) => Promise<boolean>;
	/** Tests pass a no-op. */
	wait?: Wait;
}

/** The last answer to `send`, which makes the request once per call. */
export async function askGithub(
	send: () => Promise<Response>,
	{ signal, unfinished, wait = realWait }: AskOptions = {}
): Promise<Response> {
	for (let tries = 0; ; tries += 1) {
		let ms: number | null;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: the same request again, after a wait
			const res = await send();
			ms = await waitAfter(res, tries, unfinished);
			if (ms === null || ms > MAX_WAIT_MS || tries + 1 >= MAX_TRIES) {
				return res;
			}
		} catch (error) {
			ms = FAULT_WAITS_MS[tries] ?? null;
			if (ms === null || signal?.aborted) {
				throw error;
			}
		}
		await wait(ms, signal);
	}
}
