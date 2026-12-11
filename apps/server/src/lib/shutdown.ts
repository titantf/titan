/**
 * Graceful shutdown on SIGTERM / SIGINT (deploys, scale-down):
 *
 *   1. report not-ready (`/readyz` → 503) so the load balancer drains us,
 *      and have the requests that hold their answer open on purpose (the
 *      game long-polls, `./drain.ts`) answer now;
 *   2. stop accepting connections and let in-flight requests finish, while
 *      the scheduler stops and running jobs (the game API's included) are
 *      aborted and their locks released (`stopJobs`), and background workers
 *      that are not jobs stop (`stopBackground`: the game rev watcher's
 *      change stream, so it does not outlive the Mongo connection);
 *   3. after `deadlineMs` (under the usual 30 s grace period) force-close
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
	server: { stop: (closeActiveConnections?: boolean) => Promise<void> };
	/** Stop background workers that are not jobs (game rev watcher). */
	stopBackground?: () => Promise<void>;
	/** Stop the scheduler and release job locks (`stopJobs`). */
	stopJobs: (options: { graceMs: number }) => Promise<void>;
}

export const SHUTDOWN_DEADLINE_MS = 25_000;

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
	{ deadlineMs = SHUTDOWN_DEADLINE_MS } = {}
) {
	let started: Promise<void> | null = null;
	return (signal: string): Promise<void> => {
		started ??= (async () => {
			const begin = Date.now();
			log.info({ action: "server.shutdown", phase: "draining", signal });
			markDraining();
			beginDrain();
			const drained = await settleWithin(
				Promise.all([
					deps.server.stop(false),
					deps.stopJobs({ graceMs: Math.max(0, deadlineMs - 2000) }),
					deps.stopBackground?.(),
				]),
				deadlineMs
			);
			if (!drained) {
				await deps.server.stop(true).catch(() => undefined);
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
