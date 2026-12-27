// Makes up scheduled runs that did not happen or did not finish. A cron run
// claims its schedule slot when it starts (./runner.ts), and croner only looks
// ahead, so a daily or weekly job whose slot passed during a restart, or whose
// run was cut off or failed, would wait a whole day or week. The scheduler
// (./index.ts) calls `catchUpMissed` when it starts and every 5 minutes; jobs
// opt in with `Job.catchUp`. Jobs that run every few minutes don't need it:
// their next run does the work.
import { JobRunModel } from "@hype/db";
import { Cron } from "croner";

import { jobs } from "./registry";
import { runJob } from "./runner";
import type { Job } from "./types";

/** A slot this young belongs to its own cron tick. */
const TICK_GRACE_MS = 2 * 60_000;
/** A run that failed (not one that was cut off) is tried again this often. */
export const FAILED_RETRY_MS = 60 * 60_000;

/**
 * The schedule slot a cron tick belongs to: the latest scheduled time at or
 * before now (croner fires at or after it; it compares whole seconds).
 */
export const scheduleSlot = (cron: Cron, now = new Date()): Date | undefined =>
	cron.previousRuns(1, new Date(now.getTime() + 1000))[0];

/** The latest slot of a schedule (UTC) at or before `now`. */
function latestSlot(schedule: string, now: Date): Date | undefined {
	const cron = new Cron(schedule, { paused: true, timezone: "UTC" });
	try {
		return scheduleSlot(cron, now);
	} finally {
		cron.stop();
	}
}

/**
 * Run every `catchUp` job whose latest slot has no successful run since. Safe
 * on every replica at once: the run claims the job only while that is still
 * true. A job that never ran at all (just added) waits for its first slot.
 * Returns the names of the jobs it ran.
 */
export async function catchUpMissed(
	now = new Date(),
	list: readonly Job[] = jobs
): Promise<string[]> {
	const wanted = list.filter((job) => job.catchUp);
	const runs = await JobRunModel.find(
		{ name: { $in: wanted.map((job) => job.name) } },
		{ lastFinishedAt: 1, lastStatus: 1, lastSuccessAt: 1, name: 1 }
	).lean();
	const runOf = new Map(runs.map((run) => [run.name, run]));
	const ran: string[] = [];
	for (const job of wanted) {
		const last = runOf.get(job.name);
		const slot = latestSlot(job.schedule, now);
		if (!(last && slot) || now.getTime() - slot.getTime() < TICK_GRACE_MS) {
			continue;
		}
		if (last.lastSuccessAt && last.lastSuccessAt >= slot) {
			continue;
		}
		const failedAt =
			last.lastStatus === "error" ? last.lastFinishedAt?.getTime() : undefined;
		if (
			failedAt !== undefined &&
			failedAt >= slot.getTime() &&
			now.getTime() - failedAt < FAILED_RETRY_MS
		) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one late job at a time, so a restart is not a burst
		const result = await runJob(job, "cron", { missed: true, slot });
		if (result.ran) {
			ran.push(job.name);
		}
	}
	return ran;
}
