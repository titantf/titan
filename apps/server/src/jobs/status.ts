// Job status for GET /api/jobs, /healthz (`jobs.overdue`) and /metrics:
// the last run of every registered job (JobRun) and its delayed queue rows.

import { JobRunModel } from "@hype/db";
import { isoOrNull } from "@hype/db/lib/created-at";
import { Cron } from "croner";

import { queueSummaries } from "./queue/store";
import { jobs } from "./registry";

/** A job is overdue when its last success is older than this many intervals... */
export const OVERDUE_FACTOR = 3;
/** ...and at least this old (minute jobs, clock skew, a slow run). */
export const OVERDUE_MIN_MS = 5 * 60_000;

/** Time between two consecutive runs of a cron schedule (UTC), from `from`. */
export function scheduleIntervalMs(
	schedule: string,
	from = new Date()
): number | null {
	const cron = new Cron(schedule, { paused: true, timezone: "UTC" });
	try {
		const [a, b] = cron.nextRuns(2, from);
		return a && b ? b.getTime() - a.getTime() : null;
	} finally {
		cron.stop();
	}
}

/** GET /api/jobs entry: explicit DTO (no `_id`, lock owner, lease or queue keys). */
export interface JobStatus {
	intervalMs: number | null;
	name: string;
	/** Last success (or first run, if none succeeded) older than OVERDUE_FACTOR x interval. */
	overdue: boolean;
	/** Delayed runs waiting in the queue (null when none). */
	queue: {
		nextRunAt: string | null;
		pending: number;
		/** Rows that failed at least once and wait for a retry. */
		retrying: number;
	} | null;
	run: {
		lastDurationMs: number | null;
		lastError: string | null;
		lastFinishedAt: string | null;
		lastRunAt: string | null;
		lastStatus: string | null;
		lastSuccessAt: string | null;
		runCount: number;
		/** A run holds the lock right now. */
		running: boolean;
	} | null;
	/** Backstop schedule (cron, UTC). */
	schedule: string;
}

/**
 * Status of every registered job. Overdue detection covers jobs that ran at
 * least once (a JobRun exists): a scheduler that stopped (JOBS_ENABLED=false
 * everywhere, crashed, a lock stuck) shows up after OVERDUE_FACTOR intervals
 * of the backstop schedule, which every job keeps.
 */
export async function jobStatuses(now = new Date()): Promise<JobStatus[]> {
	const [runs, queue] = await Promise.all([
		JobRunModel.find({ name: { $in: jobs.map((j) => j.name) } })
			.select(
				"name lastDurationMs lastError lastFinishedAt lastRunAt lastStatus lastSuccessAt runCount lockedUntil createdAt"
			)
			.lean(),
		queueSummaries(),
	]);
	const byName = new Map(runs.map((r) => [r.name, r]));
	return jobs.map((job) => {
		const run = byName.get(job.name);
		const queued = queue.get(job.name);
		const intervalMs = scheduleIntervalMs(job.schedule, now);
		const reference =
			run?.lastSuccessAt ?? (run?.createdAt as Date | undefined) ?? null;
		const overdue = Boolean(
			reference &&
				intervalMs &&
				now.getTime() - reference.getTime() >
					Math.max(OVERDUE_MIN_MS, OVERDUE_FACTOR * intervalMs)
		);
		return {
			intervalMs,
			name: job.name,
			overdue,
			queue: queued
				? {
						nextRunAt: isoOrNull(queued.nextRunAt),
						pending: queued.pending,
						retrying: queued.retrying,
					}
				: null,
			run: run
				? {
						lastDurationMs: run.lastDurationMs ?? null,
						lastError: run.lastError ?? null,
						lastFinishedAt: isoOrNull(run.lastFinishedAt),
						lastRunAt: isoOrNull(run.lastRunAt),
						lastStatus: run.lastStatus ?? null,
						lastSuccessAt: isoOrNull(run.lastSuccessAt),
						runCount: run.runCount ?? 0,
						running:
							run.lastStatus === "running" &&
							(run.lockedUntil?.getTime() ?? 0) > now.getTime(),
					}
				: null,
			schedule: job.schedule,
		};
	});
}

/** Names of overdue jobs (`/healthz` -> `jobs.overdue`). */
export async function overdueJobs(now = new Date()): Promise<string[]> {
	return (await jobStatuses(now)).filter((j) => j.overdue).map((j) => j.name);
}
