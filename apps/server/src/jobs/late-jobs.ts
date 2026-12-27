// Jobs that stopped running (#2420). A run that fails sends its own alert
// (runner.ts); one that never starts, hangs or is cut off by every release
// ends without an error, so nobody heard of it. This job looks for jobs that
// were due and have not finished since, and tells staff in one message, each
// job once a day until it works again. It also remembers since when a job has
// its schedule: a time that was added today was not missed yesterday (#2877).
import { JobRunModel } from "@hype/db";
import { Cron } from "croner";

import {
	claimJobAlert,
	forgetAlerts,
	rearmJobAlerts,
	STAFF_ALERT_WINDOW_MS,
	sendJobAlert,
} from "./alert";
import { DEFAULT_TIMEOUT_MS } from "./runner";
import { defineJob, type Job } from "./types";

export const LATE_JOBS_JOB = "late-jobs";
/** Alert kind on the late job's own `JobRun`. */
export const LATE_ALERT = "late";

const MINUTE_MS = 60_000;
/** A job is late two intervals after it was due, but never sooner than this... */
const LATE_MIN_MS = 90 * MINUTE_MS;
/** ...and never later than this: a daily job does not wait two days. */
const LATE_MAX_MS = 6 * 60 * MINUTE_MS;
/** After a start (each release) the jobs get this long to catch up. */
const SETTLE_MS = 10 * MINUTE_MS;
/** Names in one message; the rest is a number. */
const NAMES_MAX = 10;

/**
 * When a job that last finished at `finished` (or got its schedule then) was
 * due, if that is too long ago; null when it is on time.
 */
export function lateSince(
	schedule: string,
	finished: Date,
	now: Date
): Date | null {
	const cron = new Cron(schedule, { paused: true, timezone: "UTC" });
	try {
		const [due, next] = cron.nextRuns(2, finished);
		if (!due) {
			return null;
		}
		const intervalMs = next ? next.getTime() - due.getTime() : LATE_MAX_MS;
		const graceMs = Math.min(
			LATE_MAX_MS,
			Math.max(LATE_MIN_MS, 2 * intervalMs)
		);
		return now.getTime() - due.getTime() > graceMs ? due : null;
	} finally {
		cron.stop();
	}
}

interface RunState {
	createdAt?: Date;
	lastErrorAt?: Date | null;
	lastFinishedAt?: Date | null;
	lastRunAt?: Date | null;
	lastStatus?: string | null;
	lastSuccessAt?: Date | null;
	name: string;
	schedule?: string | null;
	scheduleSince?: Date | null;
}

/**
 * The last run failed, which has its own alert (runner.ts). Its next run does
 * not change that while it is within its time limit (#2918): the status is
 * "running" from its first second on. After a run that was cut off, or past
 * the limit, a running job counts as late.
 */
function failedLast(run: RunState, timeoutMs: number, now: Date): boolean {
	if (run.lastStatus !== "running") {
		return run.lastStatus === "error";
	}
	const failedAt = run.lastErrorAt?.getTime();
	return (
		failedAt !== undefined &&
		failedAt === run.lastFinishedAt?.getTime() &&
		now.getTime() - (run.lastRunAt?.getTime() ?? 0) <= timeoutMs
	);
}

interface LateJob {
	due: Date;
	name: string;
}

/**
 * The late jobs of `jobs`, and the ones that are on time. A schedule that is
 * not the one of the last look came with this process, at `startedAt`.
 */
async function lookAt(jobs: readonly Job[], now: Date, startedAt: Date) {
	const runs = await JobRunModel.find({
		name: { $in: jobs.map((job) => job.name) },
	})
		.select(
			"name lastStatus lastErrorAt lastFinishedAt lastRunAt lastSuccessAt createdAt schedule scheduleSince"
		)
		.lean<RunState[]>();
	const byName = new Map(runs.map((run) => [run.name, run]));
	const late: LateJob[] = [];
	const onTime: string[] = [];
	const schedules: { schedule: string; name: string; since?: Date }[] = [];
	for (const { name, schedule, timeoutMs = DEFAULT_TIMEOUT_MS } of jobs) {
		const run = byName.get(name);
		const finished = run?.lastSuccessAt ?? run?.createdAt;
		if (!(run && finished)) {
			continue; // never started: the next slot is its first
		}
		let since = run.scheduleSince;
		if (run.schedule !== schedule) {
			// The first look at a job only notes its schedule.
			since = run.schedule ? startedAt : undefined;
			schedules.push({ name, schedule, since });
		}
		const from = since && since > finished ? since : finished;
		const due = lateSince(schedule, from, now);
		if (!due) {
			onTime.push(name);
		} else if (!failedLast(run, timeoutMs, now)) {
			late.push({ due, name });
		}
	}
	if (schedules.length > 0) {
		await JobRunModel.bulkWrite(
			schedules.map(({ name, schedule, since }) => ({
				updateOne: {
					filter: { name },
					update: {
						$set: { schedule, ...(since ? { scheduleSince: since } : {}) },
					},
				},
			}))
		);
	}
	late.sort((a, b) => a.due.getTime() - b.due.getTime());
	return { late, onTime };
}

const DAY_FORMAT = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	timeZone: "UTC",
});

/** "26 Dec 06:05 UTC" */
const dueText = (due: Date) =>
	`${DAY_FORMAT.format(due)} ${due.toISOString().slice(11, 16)} UTC`;

/** What staff read. */
export function lateMessage(late: LateJob[]): string {
	const names = late
		.slice(0, NAMES_MAX)
		.map(({ due, name }) => `${name} (due ${dueText(due)})`);
	if (late.length > NAMES_MAX) {
		names.push(`${late.length - NAMES_MAX} more`);
	}
	return late.length === 1
		? `This job of the website was due and has not finished since: ${names[0]}. It did not start, it hangs, or it is cut off each time. The site's log shows which.`
		: `These jobs of the website were due and have not finished since: ${names.join(", ")}. They did not start, they hang, or they are cut off each time. The site's log shows which.`;
}

export interface LateJobsDeps {
	now?: Date;
	/** Sends one alert to staff; whether it was sent. */
	send?: typeof sendJobAlert;
	upMs?: number;
}

/** Tell staff about the jobs that are newly late. */
export async function watchLateJobs(
	jobs: readonly Job[],
	{
		now = new Date(),
		send = sendJobAlert,
		upMs = process.uptime() * 1000,
	}: LateJobsDeps = {}
): Promise<{ late: string[]; told: number }> {
	if (upMs < SETTLE_MS) {
		return { late: [], told: 0 };
	}
	const { late, onTime } = await lookAt(
		jobs,
		now,
		new Date(now.getTime() - upMs)
	);
	// On time again: the next time it is late is news at once.
	await JobRunModel.updateMany(
		{ name: { $in: onTime }, [`staffAlerts.${LATE_ALERT}`]: { $exists: true } },
		{ $unset: forgetAlerts([LATE_ALERT]) }
	);
	const claimed = await Promise.all(
		late.map(({ name }) =>
			claimJobAlert(name, LATE_ALERT, now.getTime(), {
				windowMs: STAFF_ALERT_WINDOW_MS,
				windows: "staffAlerts",
			})
		)
	);
	const news = late.filter((_, index) => claimed[index]);
	const names = late.map(({ name }) => name);
	if (news.length === 0) {
		return { late: names, told: 0 };
	}
	const message = lateMessage(news);
	const sent = await send(
		{
			job: LATE_JOBS_JOB,
			kind: LATE_ALERT,
			lines: [message],
			staff: message,
			title: news.length === 1 ? "Job stopped" : "Jobs stopped",
		},
		// Each late job claimed its own window above.
		{ claim: () => Promise.resolve(true), now: now.getTime() }
	);
	if (!sent) {
		await Promise.all(
			news.map(({ name }) => rearmJobAlerts(name, [LATE_ALERT]))
		);
	}
	return { late: names, told: sent ? news.length : 0 };
}

/** The job; `jobs` is read when it runs, since the registry holds this job too. */
export const lateJobsWatch = (jobs: () => readonly Job[]): Job =>
	defineJob({
		name: LATE_JOBS_JOB,
		run: () => watchLateJobs(jobs()),
		schedule: "7-59/10 * * * *",
		timeoutMs: 2 * MINUTE_MS,
	});
