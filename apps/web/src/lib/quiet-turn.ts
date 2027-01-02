import { performance } from "node:perf_hooks";

// Signed-out profile pages step back while the website process is busy
// (src/proxy.ts, #2032). Pages, the site's own API calls and those of the game
// servers all go through its one main thread. On 2 January 2027 that thread ran
// 950 to 1,000 ms of a second, and every API call waited behind it. Three
// quarters of the full page loads then were profiles, nearly all from a crawler
// with a current browser. Drawing one takes about 20 ms, and a wave is allowed
// ten at once (profile-line.ts).
//
// So they open one by one, and only when the thread had time left in the last
// moment. Nobody is refused: a guest on a quiet site opens at once, and nobody
// waits longer here than QUIET_MAX_WAIT_MS.

/** How often the process is looked at; one page opens per look. */
export const QUIET_LOOK_MS = 50;
/** Above this share of work in the last look, profiles wait. */
export const BUSY_SHARE = 0.8;
/** The longest wait in this line. */
export const QUIET_MAX_WAIT_MS = 2000;

const REPORT_EVERY_MS = 10 * 60_000;

interface Waiting {
	open: () => void;
	until: number;
}

/**
 * One line per web process. `busyShare()` is the share of work since it was
 * last asked, 0 to 1; `look()` runs every QUIET_LOOK_MS.
 */
export function createQuietTurn(
	busyShare: () => number,
	report: (line: string) => void = () => undefined,
	now: () => number = Date.now
) {
	const line: Waiting[] = [];
	/** Whether a page may open before the next look. */
	let free = true;
	let waited = 0;
	let reportedAt = 0;
	return {
		look() {
			const at = now();
			free = busyShare() <= BUSY_SHARE;
			while (line[0] && line[0].until <= at) {
				line.shift()?.open();
			}
			if (free && line.length > 0) {
				line.shift()?.open();
				free = false;
			}
			if (waited > 0 && at - reportedAt >= REPORT_EVERY_MS) {
				report(`[crawl] busy moments, profiles that waited: ${waited}`);
				reportedAt = at;
				waited = 0;
			}
		},
		/** Resolves when this page may open; null when that is now. */
		turn(): Promise<void> | null {
			if (free && line.length === 0) {
				free = false;
				return null;
			}
			waited += 1;
			return new Promise((open) => {
				line.push({ open, until: now() + QUIET_MAX_WAIT_MS });
			});
		},
	};
}

/** The line of this process, with its own clock that never keeps it running. */
export function startQuietTurn(report: (line: string) => void) {
	let last = performance.eventLoopUtilization();
	const quiet = createQuietTurn(() => {
		const next = performance.eventLoopUtilization();
		const { utilization } = performance.eventLoopUtilization(next, last);
		last = next;
		return utilization;
	}, report);
	setInterval(quiet.look, QUIET_LOOK_MS).unref();
	return quiet;
}
