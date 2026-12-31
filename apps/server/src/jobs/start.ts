// The jobs marked `runOnStart` run once when the scheduler starts, so at every
// deploy. There are about sixty, and all of them used to start in the same
// second, just when the players come back to the new server (#5234). Now a few
// run at a time, in the order of the registry. Each has its schedule too, so
// none depends on this run.
import { log } from "evlog";

import type { Job } from "./types";

/** Start runs at the same time. */
export const START_RUNS_AT_ONCE = 4;

type StartJob = Pick<Job, "name" | "runOnStart">;

/**
 * Runs every `runOnStart` job of `jobs` once through `run`, at most
 * `START_RUNS_AT_ONCE` together. A run that throws is logged, and the next one
 * starts. Resolves when all have ended.
 */
export async function runStartJobs<T extends StartJob>(
	jobs: readonly T[],
	run: (job: T) => Promise<unknown>
): Promise<void> {
	// One list for all lanes: each takes the next job when its own has ended.
	const waiting = jobs.filter((job) => job.runOnStart);
	const lane = async () => {
		for (let job = waiting.shift(); job; job = waiting.shift()) {
			try {
				// biome-ignore lint/performance/noAwaitInLoops: one run at a time in each lane is the point
				await run(job);
			} catch (error) {
				log.error({
					action: "job.start_failed",
					error: error instanceof Error ? error.message : String(error),
					job: job.name,
				});
			}
		}
	};
	await Promise.all(Array.from({ length: START_RUNS_AT_ONCE }, lane));
}
