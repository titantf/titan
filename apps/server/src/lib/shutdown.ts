/**
 * Graceful shutdown on SIGTERM / SIGINT (deploys, scale-down):
 *
 *   0. have the requests that hold their answer open on purpose (the game
 *      long-polls, `./drain.ts`) answer now, and keep serving for `lingerMs`
 *      while every answer asks to close its connection (`lastAnswer`). The
 *      site keeps connections to the API open for its next requests; closing
 *      one of them as a request came in lost that request, a 500 for the
 *      visitor (#2355);
 *   1. keep serving until the process is calm (`whenCalm`, well under a
 *      second, 2 s at most): requests that queued up while it was busy are
 *      read and answered. Closing the listener on top of that queue reset
 *      them (#635);
 *   2. report not-ready (`/readyz` → 503) and, in the same step, so that
 *      nothing queues up in between, stop accepting connections. In-flight
 *      requests finish, while
 *      the scheduler stops and running jobs (the game API's included) are
 *      aborted and their locks released (`stopJobs`), and background workers
 *      that are not jobs stop (`stopBackground`: the game rev watcher's
 *      change stream, so it does not outlive the Mongo connection);
 *   3. wait for the posts to Discord that are under way (`finishPosts`): the
 *      requests and jobs that made them are done, and a post cut off here
 *      is lost (`./discord-work.ts`). The same for emails that are not in
 *      the outbox yet;
 *   4. after `deadlineMs` (under the usual 30 s grace period) force-close
 *      whatever is left, dispose the Effect application runtime
 *      (`disposeRuntime`: fibers still running are interrupted, a
 *      transaction in progress finishes first), disconnect MongoDB and
 *      exit 0.
 */
import { log } from "evlog";

import { beginDrain } from "./drain";
import { markDraining } from "./health";

export interface ShutdownDeps {
	/** Disconnect the database (`mongoose.disconnect`). */
	disconnect: () => Promise<void>;
	/** Dispose the Effect application runtime (`disposeAppRuntime`). */
	disposeRuntime?: () => Promise<void>;
	exit: (code: number) => void;
	/** Wait for the posts to Discord that are under way (`postsDone`). */
	finishPosts?: () => Promise<void>;
	server: { stop: (closeActiveConnections?: boolean) => Promise<void> };
	/** Stop background workers that are not jobs (game rev watcher). */
	stopBackground?: () => Promise<void>;
	/** Stop the scheduler and release job locks (`stopJobs`). */
	stopJobs: (options: { graceMs: number }) => Promise<void>;
}

export const SHUTDOWN_DEADLINE_MS = 25_000;

/**
 * How long the process still serves after the signal. Every connection that
 * is in use gets an answer in this time and is not used again.
 */
export const LINGER_MS = 3000;

/** The longest wait for a calm moment before the listener closes. */
const CALM_MAX_MS = 2000;
/** One look at the event loop, and the delay that still counts as calm. */
const CALM_STEP_MS = 20;
const CALM_LAG_MS = 10;
const CALM_STEPS = 3;

/**
 * Resolves when timers fire on time a few times in a row, so nothing is
 * queued behind a busy moment, or after `maxMs`.
 */
const whenCalm = async (maxMs: number) => {
	const begin = performance.now();
	let calm = 0;
	while (calm < CALM_STEPS && performance.now() - begin < maxMs) {
		const asleep = performance.now();
		// biome-ignore lint/performance/noAwaitInLoops: each step measures the loop after the one before
		await new Promise((resolve) => setTimeout(resolve, CALM_STEP_MS));
		const lag = performance.now() - asleep - CALM_STEP_MS;
		calm = lag <= CALM_LAG_MS ? calm + 1 : 0;
	}
};

const settleWithin = async (promise: Promise<unknown>, ms: number) => {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timedOut = await Promise.race([
		promise.then(
			() => false,
			() => false
		),
		new Promise<boolean>((resolve) => {
			timer = setTimeout(() => resolve(true), ms);
		}),
	]);
	clearTimeout(timer);
	return !timedOut;
};

/** Returns the signal handler; repeated signals while draining are ignored. */
export function createShutdown(
	deps: ShutdownDeps,
	{ deadlineMs = SHUTDOWN_DEADLINE_MS, lingerMs = LINGER_MS } = {}
) {
	let started: Promise<void> | null = null;
	return (signal: string): Promise<void> => {
		started ??= (async () => {
			const begin = Date.now();
			beginDrain();
			await new Promise((resolve) =>
				setTimeout(resolve, Math.min(lingerMs, deadlineMs / 4))
			);
			await whenCalm(Math.min(CALM_MAX_MS, deadlineMs / 4));
			markDraining();
			const stopped = deps.server.stop(false);
			log.info({
				action: "server.shutdown",
				phase: "draining",
				servedMs: Date.now() - begin,
				signal,
			});
			// The waits above count: the whole shutdown stays under the grace period.
			const leftMs = Math.max(0, deadlineMs - (Date.now() - begin));
			const drained = await settleWithin(
				Promise.all([
					stopped,
					deps.stopJobs({ graceMs: Math.max(0, leftMs - 2000) }),
					deps.stopBackground?.(),
				]),
				leftMs
			);
			if (!drained) {
				await deps.server.stop(true).catch(() => undefined);
			}
			if (deps.finishPosts) {
				await settleWithin(
					deps.finishPosts(),
					Math.max(0, deadlineMs - (Date.now() - begin))
				);
			}
			if (deps.disposeRuntime) {
				await settleWithin(deps.disposeRuntime(), 2000);
			}
			await settleWithin(deps.disconnect(), 2000);
			log.info({
				action: "server.shutdown",
				durationMs: Date.now() - begin,
				forced: !drained,
				phase: "done",
				signal,
			});
			deps.exit(0);
		})();
		return started;
	};
}
