/**
 * The proxy's view of the API (src/proxy.ts): is it down right now? While it
 * is, pages answer 503 + Retry-After with the API-down page and `/api/*`
 * answers 503 `API_UNAVAILABLE`, instead of every render waiting on a
 * failing fetch and falling into the error boundary (where Next cannot set
 * a 503).
 *
 * Driven by page and API requests, no timer: while the API is up a request
 * starts a background probe of the API's `/readyz` (lib/health.ts) at most
 * every `upEveryMs` and never waits for it (no latency on a healthy site).
 * One failed probe shortens the interval to `suspectEveryMs`; only
 * `failuresToDown` failures in a row mark the API down, so one slow probe
 * under load does not take the site offline. From the last failure before
 * that on, a request waits for its probe, so the request that sees the
 * deciding failure already gets the 503 page; while down, a request waits
 * for a probe (at most every `suspectEveryMs`), so the first request after
 * the API is back is served normally.
 *
 * Time to the 503 after the API stops (with requests coming in): the next
 * probe within `upEveryMs` (5 s), then two more `suspectEveryMs` (2 s)
 * apart: about 9 s for a refused connection or a DNS failure, at most about
 * 14 s when every probe runs into its 3 s timeout.
 */

export interface ApiWatchOptions {
	failuresToDown: number;
	suspectEveryMs: number;
	upEveryMs: number;
}

export const API_WATCH_DEFAULTS: ApiWatchOptions = {
	failuresToDown: 3,
	suspectEveryMs: 2000,
	upEveryMs: 5000,
};

/** The API's readiness probe time budget for the watch (lenient under load). */
export const API_WATCH_PROBE_TIMEOUT_MS = 3000;

export interface ApiWatch {
	/** Whether the API counts as down for this request. */
	isDown: () => Promise<boolean>;
}

export function createApiWatch(
	probe: () => Promise<boolean>,
	now: () => number = Date.now,
	options: ApiWatchOptions = API_WATCH_DEFAULTS
): ApiWatch {
	let down = false;
	let failures = 0;
	let checkedAt = Number.NEGATIVE_INFINITY;
	let pending: Promise<void> | null = null;

	const record = (ready: boolean) => {
		if (ready) {
			failures = 0;
			down = false;
			return;
		}
		failures += 1;
		if (failures >= options.failuresToDown) {
			down = true;
		}
	};

	const startProbe = (): Promise<void> => {
		checkedAt = now();
		pending = probe()
			.then(record, () => record(false))
			.finally(() => {
				pending = null;
			});
		return pending;
	};

	return {
		async isDown() {
			const every = failures > 0 ? options.suspectEveryMs : options.upEveryMs;
			const due = now() - checkedAt >= every;
			const running = pending ?? (due ? startProbe() : null);
			const deciding = failures >= options.failuresToDown - 1;
			if ((down || deciding) && running) {
				await running;
			}
			return down;
		},
	};
}
