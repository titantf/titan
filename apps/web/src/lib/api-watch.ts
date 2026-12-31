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
 * apart: about 9 s for a refused connection or a DNS failure.
 *
 * A probe that runs into its 3 s timeout says less: a busy API pauses for up
 * to 10 s and then answers everything that waited. With three of those, the
 * waiting requests got a 503 a moment before the API was back (#5382). So it
 * takes `slowToDown` failures in a row when they are timeouts, at most about
 * 23 s. Each change is logged with its reason.
 */

/** What one probe saw. */
export interface ApiProbe {
	detail: string;
	ready: boolean;
	/** It ran out of time: the API may only be busy. */
	slow?: boolean;
}

export interface ApiWatchOptions {
	failuresToDown: number;
	slowToDown: number;
	suspectEveryMs: number;
	upEveryMs: number;
}

export const API_WATCH_DEFAULTS: ApiWatchOptions = {
	failuresToDown: 3,
	slowToDown: 6,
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
	probe: () => Promise<ApiProbe>,
	now: () => number = Date.now,
	options: ApiWatchOptions = API_WATCH_DEFAULTS,
	log: (line: string) => void = () => undefined
): ApiWatch {
	let down = false;
	let downAt = 0;
	/** Failed probes in a row, and how many of them were not timeouts. */
	let failures = 0;
	let refusals = 0;
	let checkedAt = Number.NEGATIVE_INFINITY;
	let pending: Promise<void> | null = null;

	/** Whether `more` failures from now would mark the API down. */
	const downAfter = (more: number) =>
		refusals + more >= options.failuresToDown ||
		failures + more >= options.slowToDown;

	const record = ({ detail, ready, slow = false }: ApiProbe) => {
		if (ready) {
			if (down) {
				const seconds = Math.round((now() - downAt) / 1000);
				log(`[api-watch] the API answers again after ${seconds} s`);
			}
			failures = 0;
			refusals = 0;
			down = false;
			return;
		}
		failures += 1;
		refusals += slow ? 0 : 1;
		if (!down && downAfter(0)) {
			down = true;
			downAt = now();
			log(
				`[api-watch] the API counts as down after ${failures} failed checks: ${detail}`
			);
		}
	};

	const startProbe = (): Promise<void> => {
		checkedAt = now();
		pending = probe()
			.then(record, () => record({ detail: "probe failed", ready: false }))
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
			if ((down || downAfter(1)) && running) {
				await running;
			}
			return down;
		},
	};
}
