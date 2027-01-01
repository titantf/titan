// Runs one job under its Mongo lock (JobRun), so only one instance runs a
// given job at a time, whatever started it: a cron tick, a manual run, a
// delayed job (./queue) or a change-stream trigger (./stream). Every run is
// logged, counted (hype_job_runs_total) and alerts on failure (./alert).
import { hostname } from "node:os";
import { JobRunModel } from "@hype/db";
import { log } from "evlog";

import { trackWork } from "../lib/memory-watch";
import { incCounter } from "../lib/metrics";
import {
	alertJobFailure,
	FAILURE_ALERT,
	forgetAlerts,
	sendJobAlert,
} from "./alert";
import { alertPartFailed } from "./part-failed";
import type { Job, JobTrigger } from "./types";

/** This process, in locks, claims and alerts (`host:pid:random`). */
export const INSTANCE_ID = `${hostname()}:${process.pid}:${crypto.randomUUID().slice(0, 8)}`;
export const DEFAULT_TIMEOUT_MS = 10 * 60_000;
/** A running job extends its lock this often (and at most every minute). */
const MAX_HEARTBEAT_MS = 60_000;
/** The process that was cut off is gone by then (30 s grace period). */
const RESUME_AFTER_MS = 60_000;
/**
 * A slot is resumed this long at most, however often it is cut off. Shorter
 * than the time between two slots of any `resume` job.
 */
const RESUME_WITHIN_MS = 2 * 3_600_000;

export type JobRunResult =
	| { ran: false; reason: "locked" | "draining" }
	| { ran: true; status: "ok"; result: unknown; durationMs: number }
	| {
			ran: true;
			status: "error" | "interrupted";
			error: string;
			durationMs: number;
	  };

/** Aborted by `drainRuns()` (SIGTERM): running jobs see it on `ctx.signal`. */
let shutdown = new AbortController();
const running = new Set<Promise<JobRunResult>>();

/** Shutdown started: no new runs. */
export const isDraining = () => shutdown.signal.aborted;

/** For a test file that drained the runner: files after it share this module. */
export function undoDrainForTests(): void {
	shutdown = new AbortController();
	running.clear();
}

/** Rows of jobs whose last run was cut off by a shutdown, soon after its slot. */
const cutOff = (now: Date) => ({
	lastFinishedAt: { $lte: new Date(now.getTime() - RESUME_AFTER_MS) },
	lastSlot: { $gte: new Date(now.getTime() - RESUME_WITHIN_MS) },
	lastStatus: "interrupted" as const,
});

interface RunOptions {
	/** Make up `slot`, also when a run that did not succeed claimed it. */
	missed?: boolean;
	/** Only when the last run was cut off (`resumeRuns`). */
	resume?: boolean;
	/** The schedule slot of a cron run. */
	slot?: Date;
}

/**
 * Claim the job's lock. A cron run also claims its schedule slot
 * (`lastSlot < slot`), so a replica whose tick fires after another replica
 * already finished the same slot does not run it a second time. A resumed run
 * claims the cut-off one: its status is "running" from then on, so a second
 * instance finds nothing to resume. A run that makes up a missed slot
 * (`missed`, ./catch-up.ts) claims it while no run succeeded since: the run
 * that claimed it first may have been killed or have failed.
 */
async function acquireLock(
	name: string,
	timeoutMs: number,
	{ missed = false, resume = false, slot }: RunOptions
) {
	const now = new Date();
	try {
		return await JobRunModel.findOneAndUpdate(
			{
				lockedUntil: { $lte: now },
				name,
				...(slot
					? {
							$or: missed
								? [{ lastSuccessAt: null }, { lastSuccessAt: { $lt: slot } }]
								: [{ lastSlot: null }, { lastSlot: { $lt: slot } }],
						}
					: {}),
				...(resume ? cutOff(now) : {}),
			},
			{
				$inc: { runCount: 1 },
				$set: {
					lastRunAt: now,
					lastStatus: "running",
					lockedBy: INSTANCE_ID,
					lockedUntil: new Date(now.getTime() + timeoutMs),
					...(slot ? { lastSlot: slot } : {}),
				},
			},
			{ returnDocument: "after", upsert: !resume }
		).lean();
	} catch (error) {
		// Duplicate key on upsert = another instance holds the lock (or the slot).
		if ((error as { code?: number }).code === 11_000) {
			return null;
		}
		throw error;
	}
}

/** Keep the lock while the job runs, even past `timeoutMs` if it ignores its signal. */
function startHeartbeat(name: string, timeoutMs: number) {
	const timer = setInterval(
		() => {
			JobRunModel.updateOne(
				{ lockedBy: INSTANCE_ID, name },
				{ $set: { lockedUntil: new Date(Date.now() + timeoutMs) } }
			).catch((error: unknown) => {
				log.warn({
					action: "job.heartbeat",
					error: error instanceof Error ? error.message : String(error),
					job: name,
				});
			});
		},
		Math.min(MAX_HEARTBEAT_MS, Math.max(1000, Math.floor(timeoutMs / 2)))
	);
	timer.unref?.();
	return () => clearInterval(timer);
}

async function finishRun(
	name: string,
	status: "ok" | "error" | "interrupted",
	error: string | null,
	durationMs: number,
	/** What a success counts for; the end of the run when left out. */
	successAt?: Date
) {
	const now = new Date();
	await JobRunModel.updateOne(
		{ lockedBy: INSTANCE_ID, name },
		{
			$set: {
				lastDurationMs: durationMs,
				lastError: error ? error.slice(0, 2000) : null,
				lastFinishedAt: now,
				lastStatus: status,
				lockedUntil: now,
				...(status === "ok" ? { lastSuccessAt: successAt ?? now } : {}),
				...(status === "error" ? { lastErrorAt: now } : {}),
			},
			// A success re-arms the failure alert (jobs/alert.ts), same write.
			...(status === "ok" ? { $unset: forgetAlerts([FAILURE_ALERT]) } : {}),
		}
	);
}

/** A job's return value, short enough for one log field. */
export function summarizeResult(result: unknown): unknown {
	if (result === undefined || result === null) {
		return null;
	}
	if (typeof result !== "object") {
		return result;
	}
	try {
		const json = JSON.stringify(result);
		return json.length <= 500 ? result : `${json.slice(0, 497)}...`;
	} catch {
		return "[unserialisable]";
	}
}

/**
 * A `catchUp` run is good for the slots up to its start. One that is still
 * busy when the next slot comes (made up late, or started by hand) did last
 * period's work: with its end as the time of success, the new slot looked done
 * and its day or week was left out. A tick can be a moment early, so its own
 * slot counts too.
 */
const goodUntil = (startedAt: Date, slot?: Date): Date =>
	slot && slot > startedAt ? slot : startedAt;

async function execute(
	job: Job,
	trigger: JobTrigger,
	timeoutMs: number,
	/** The job worked at least once before this run. */
	everWorked: boolean,
	slot?: Date
): Promise<JobRunResult> {
	const startedAt = new Date();
	const limit = AbortSignal.timeout(timeoutMs);
	const signal = AbortSignal.any([limit, shutdown.signal]);
	const ctx = {
		alert: async (
			kind: string,
			message: string,
			data?: Record<string, unknown>,
			options?: { once?: boolean }
		) => {
			log.warn({ action: "job.alert", data, job: job.name, kind, message });
			await sendJobAlert({
				job: job.name,
				kind,
				lines: [message, `**Host:** ${INSTANCE_ID}`],
				once: options?.once,
				staff: message,
				title: `Job alert: ${job.name}`,
			}).catch(() => undefined);
		},
		log: (message: string, data?: Record<string, unknown>) =>
			log.info({ action: "job.log", data, job: job.name, message }),
		name: job.name,
		signal,
		slot,
		startedAt,
		trigger,
	};
	const stopHeartbeat = startHeartbeat(job.name, timeoutMs);
	const done = trackWork("job", () => job.name);
	try {
		const result = await job.run(ctx);
		if (job.resume || job.catchUp || trigger === "queue") {
			// Many jobs just return early on their signal: cut off, not done. The
			// queue deletes the rows of a run that is done (./queue/dispatcher.ts).
			shutdown.signal.throwIfAborted();
		}
		if (!job.untilLimit) {
			limit.throwIfAborted();
		}
		await alertPartFailed(job, result, ctx.alert);
		const durationMs = Date.now() - startedAt.getTime();
		await finishRun(
			job.name,
			"ok",
			null,
			durationMs,
			job.catchUp ? goodUntil(startedAt, slot) : undefined
		);
		incCounter("hype_job_runs_total", { job: job.name, status: "ok" });
		// One event per successful run (failures: `job.failed` below).
		log.info({
			action: "job.run",
			durationMs,
			job: job.name,
			result: summarizeResult(result),
			status: "ok",
			trigger,
		});
		return { durationMs, ran: true, result, status: "ok" };
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		const status = shutdown.signal.aborted ? "interrupted" : "error";
		const durationMs = Date.now() - startedAt.getTime();
		log.error({
			action: "job.failed",
			durationMs,
			error: {
				message,
				name: error instanceof Error ? error.name : undefined,
				stack: error instanceof Error ? error.stack : undefined,
			},
			job: job.name,
			outcome: status,
			trigger,
		});
		await finishRun(job.name, status, message, durationMs);
		incCounter("hype_job_runs_total", { job: job.name, status });
		if (status === "error") {
			alertJobFailure({
				error: message,
				everWorked,
				host: INSTANCE_ID,
				job: job.name,
				schedule: job.schedule,
				trigger,
			}).catch(() => undefined);
		}
		return { durationMs, error: message, ran: true, status };
	} finally {
		done();
		stopHeartbeat();
	}
}

/**
 * Run a job now if its lock (and, for cron runs, its schedule `slot`) is
 * free. Never throws for job failures; refuses once shutdown started.
 */
export async function runJob(
	job: Job,
	trigger: JobTrigger,
	options: RunOptions = {}
): Promise<JobRunResult> {
	if (shutdown.signal.aborted) {
		return { ran: false, reason: "draining" };
	}
	const timeoutMs = job.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	const lock = await acquireLock(job.name, timeoutMs, options);
	if (!lock) {
		return { ran: false, reason: "locked" };
	}
	const run = execute(
		job,
		trigger,
		timeoutMs,
		Boolean(lock.lastSuccessAt),
		options.slot
	);
	running.add(run);
	try {
		return await run;
	} finally {
		running.delete(run);
	}
}

/**
 * Run the `resume` jobs again whose cron run a shutdown cut off, under their
 * lock and for the same slot. A run that fails is not repeated here, and one
 * that is cut off again is resumed until RESUME_WITHIN_MS after its slot.
 */
export async function resumeRuns(
	candidates: readonly Job[]
): Promise<JobRunResult[]> {
	const resumable = candidates.filter((job) => job.resume);
	const rows = await JobRunModel.find({
		...cutOff(new Date()),
		name: { $in: resumable.map((job) => job.name) },
	})
		.select("name")
		.lean();
	const names = new Set(rows.map((row) => row.name));
	return await Promise.all(
		resumable
			.filter((job) => names.has(job.name))
			.map((job) => runJob(job, "cron", { resume: true }))
	);
}

/**
 * Shutdown: abort running jobs (`ctx.signal`), wait up to `graceMs` for
 * them, then release every lock this instance still holds
 * (`lastStatus: "interrupted"`) so other replicas can run those jobs right
 * away instead of after `lockedUntil`.
 */
export async function drainRuns({ graceMs }: { graceMs: number }) {
	shutdown.abort(new Error("Server shutting down"));
	if (running.size > 0) {
		let timer: ReturnType<typeof setTimeout> | undefined;
		await Promise.race([
			Promise.allSettled([...running]),
			new Promise<void>((resolve) => {
				timer = setTimeout(resolve, graceMs);
			}),
		]);
		clearTimeout(timer);
	}
	const now = new Date();
	await JobRunModel.updateMany(
		{ lastStatus: "running", lockedBy: INSTANCE_ID },
		{
			$set: {
				lastError: "Interrupted by shutdown",
				lastFinishedAt: now,
				lastStatus: "interrupted",
				lockedUntil: now,
			},
		}
	);
}
