// One run of the `bulk-jobs` job: works off what is due, a few players at a
// time, and looks for new jobs while it is at it. It ends when nothing is due
// or its time is up, and asks for the next run when work is left.
import { setTimeout as sleep } from "node:timers/promises";

import { sweepArrivals } from "./auto";
import { claimJob } from "./claims";
import { workJob } from "./engine";
import type { ObjectId } from "./types";
import { wakeWorker } from "./wake";

/** Players' jobs worked on at the same time. */
const WORKERS = 4;
/** How often a run with a free place looks for a new job. */
const POLL_MS = 500;
/** One run's time, well under the job's lock (jobs/pkg-bulk-jobs.ts). */
const RUN_MS = 90_000;

export async function runBulkJobs(
	options: { signal?: AbortSignal } = {}
): Promise<{ worked: number }> {
	const signals = [AbortSignal.timeout(RUN_MS)];
	if (options.signal) {
		signals.push(options.signal);
	}
	const signal = AbortSignal.any(signals);
	const working = new Map<ObjectId, Promise<void>>();
	let worked = 0;
	const fill = async () => {
		if (!signal.aborted) {
			await sweepArrivals();
		}
		while (!signal.aborted && working.size < WORKERS) {
			// biome-ignore lint/performance/noAwaitInLoops: each claim leaves out the ones before it
			const job = await claimJob([...working.keys()]);
			if (!job) {
				return;
			}
			worked += 1;
			const { _id } = job;
			working.set(
				_id,
				workJob(job, { signal }).finally(() => working.delete(_id))
			);
		}
	};
	try {
		await fill();
		while (working.size > 0) {
			// biome-ignore lint/performance/noAwaitInLoops: waits for a free place or the next look
			await Promise.race([...working.values(), sleep(POLL_MS)]);
			await fill();
		}
	} finally {
		await Promise.all(working.values());
		await wakeWorker();
	}
	return { worked };
}
