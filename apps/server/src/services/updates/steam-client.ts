// Polite requests to Steam for the updates importer: one at a time, at least
// 1.1 s apart across the whole process, a user agent that names titan.tf (no
// personal data), retries with backoff on 429, 5xx and network errors. Every
// request goes through the news fetcher's guard (public addresses only, size
// and time limits). Tests pass their own `SteamFetch` with recorded answers.
import { FeedFetchError } from "../social/news/errors";
import { guardedFetch } from "../social/news/fetch";

export const STEAM_USER_AGENT =
	"titan.tf updates importer (+https://titan.tf/updates)";
/** Smallest gap between two requests to Steam (Steam asks for 1 per second). */
export const STEAM_MIN_GAP_MS = 1100;
const TRIES = 5;
const BACKOFF_BASE_MS = 2000;
const BACKOFF_MAX_MS = 60_000;
const TIMEOUT_MS = 30_000;
/** Statuses worth another try. */
const RETRY_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const RETRY_CODES = new Set(["TIMEOUT", "UNREACHABLE"]);

export interface SteamAnswer {
	body: Buffer;
	contentType: string;
}

export type SteamFetch = (
	url: string,
	opts: { accept: string; maxBytes: number; signal?: AbortSignal }
) => Promise<SteamAnswer>;

const sleep = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason);
			return;
		}
		const timer = setTimeout(resolve, ms);
		signal?.addEventListener(
			"abort",
			() => {
				clearTimeout(timer);
				reject(signal.reason);
			},
			{ once: true }
		);
	});

let queue: Promise<unknown> = Promise.resolve();
let lastAt = 0;

/** Runs `fn` after the previous Steam request, at least the gap after it. */
function paced<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
	const run = async () => {
		const wait = lastAt + STEAM_MIN_GAP_MS - Date.now();
		if (wait > 0) {
			await sleep(wait, signal);
		}
		try {
			return await fn();
		} finally {
			lastAt = Date.now();
		}
	};
	const next = queue.then(run, run);
	queue = next.catch(() => undefined);
	return next;
}

const retryable = (error: unknown): boolean =>
	error instanceof FeedFetchError &&
	(RETRY_CODES.has(error.code) ||
		(error.code === "HTTP_ERROR" &&
			RETRY_STATUSES.has(error.sourceStatus ?? 0)));

/** The real fetcher: guarded, paced and retried. */
export const politeSteamFetch: SteamFetch = async (url, opts) => {
	for (let attempt = 1; ; attempt += 1) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one request at a time, by design
			const answer = await paced(
				() =>
					guardedFetch({
						accept: opts.accept,
						maxBytes: opts.maxBytes,
						signal: opts.signal,
						timeoutMs: TIMEOUT_MS,
						url,
						userAgent: STEAM_USER_AGENT,
					}),
				opts.signal
			);
			if (answer.notModified) {
				throw new FeedFetchError("HTTP_ERROR", "Steam answered 304.", {
					sourceStatus: 304,
				});
			}
			return { body: answer.body, contentType: answer.contentType };
		} catch (error) {
			if (attempt >= TRIES || !retryable(error)) {
				throw error;
			}
			const hinted = (error as FeedFetchError).retryAfterSeconds;
			const backoff = Math.min(
				BACKOFF_MAX_MS,
				BACKOFF_BASE_MS * 2 ** (attempt - 1)
			);
			await sleep(Math.max(backoff, (hinted ?? 0) * 1000), opts.signal);
		}
	}
};
