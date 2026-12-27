// Asks for a run of the `bulk-jobs` job. An insert does that through the
// change stream (jobs/stream/triggers.ts); this is for jobs that go on later.
import { AutoOpeningModel, BulkJobModel } from "@hype/db";

import { triggerJobs } from "../../jobs/queue/store";

/** Name of the job (jobs/pkg-bulk-jobs.ts) and of its row in the queue. */
export const BULK_JOBS_JOB = "bulk-jobs";
/** The queue key the event triggers use: one waiting run per job. */
const TRIGGER_KEY = "event";
/** Running jobs looked at for the next due time. */
const LOOK_AT = 50;
/** New chests that wait for the end of another job (#2281): the next look. */
const ARRIVALS_MS = 5000;

/** Asks for a run when the first unfinished job can go on, or new chests wait; else none. */
export async function wakeWorker(): Promise<void> {
	const rows = await BulkJobModel.find(
		{ status: "running" },
		{ lockedUntil: 1, nextAt: 1 }
	)
		.sort({ nextAt: 1 })
		.limit(LOOK_AT)
		.lean<{ lockedUntil: Date; nextAt: Date }[]>();
	const due = rows.map(({ lockedUntil, nextAt }) =>
		Math.max(lockedUntil.getTime(), nextAt.getTime())
	);
	if (await AutoOpeningModel.exists({})) {
		due.push(Date.now() + ARRIVALS_MS);
	}
	if (due.length === 0) {
		return;
	}
	const runAt = new Date(Math.max(Date.now(), Math.min(...due)));
	await triggerJobs([{ key: TRIGGER_KEY, name: BULK_JOBS_JOB, runAt }]);
}
