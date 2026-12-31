// Delayed job dispatcher (scheduler process only). Sleeps until the next row
// is due, wakes early when the job change stream reports a row that is due
// sooner (`wake`), claims every due row of one job and runs that job through
// `runJob` (the JobRun lock: a backstop cron run of the same job and a queued
// run never overlap). Then: success deletes the rows (or releases the ones
// re-armed meanwhile), a busy lock or a shutdown hands them back, a failure
// retries with exponential back-off and, after MAX_ATTEMPTS, moves them to
// the dead-letter collection (never dropped; staff requeue) and alerts. Different jobs
// run side by side; one job runs at most once at a time here.
import { log } from "evlog";

import { incCounter } from "../../lib/metrics";
import { sendJobAlert } from "../alert";
import { findJob } from "../registry";
import {
	DEFAULT_TIMEOUT_MS,
	INSTANCE_ID,
	isDraining,
	type JobRunResult,
	runJob,
} from "../runner";
import type { Job } from "../types";
import {
	type ClaimedRow,
	claimDue,
	completeClaim,
	deadLetterClaim,
	dropJobRows,
	nextDueName,
	nextWakeAt,
	retryClaim,
	returnClaim,
} from "./store";

/** Failed runs of one row before it is dead-lettered (and staff alerted). */
export const QUEUE_MAX_ATTEMPTS = 8;
/** First retry delay after a failed run; doubles per attempt up to QUEUE_RETRY_MAX_MS. */
export const QUEUE_RETRY_BASE_MS = 10_000;
export const QUEUE_RETRY_MAX_MS = 15 * 60_000;
/** Wait before trying again when the job's lock is held (a backstop run). */
export const QUEUE_BUSY_RETRY_MS = 5000;
/** A claim outlives the job's own timeout by this much. */
const LEASE_MARGIN_MS = 60_000;
/** Longest sleep while the change stream is up (a missed wake-up costs at most this). */
export const QUEUE_SAFETY_WAKE_MS = 5 * 60_000;
/** Longest sleep while the change stream is down (no wake-ups arrive). */
export const QUEUE_FALLBACK_WAKE_MS = 30_000;
/**
 * How long past its time a row of an unknown job stays. During a release the
 * old API still looks at the queue: a job it does not know may be a new one,
 * whose runs belong to the next version.
 */
export const QUEUE_UNKNOWN_KEEP_MS = 24 * 60 * 60_000;
/** Alert kind when rows are dead-lettered after QUEUE_MAX_ATTEMPTS (jobs/alert.ts). */
export const QUEUE_DROPPED_ALERT = "queue-dropped";

export const retryDelayMs = (attempts: number) =>
	Math.min(
		QUEUE_RETRY_MAX_MS,
		QUEUE_RETRY_BASE_MS * 2 ** Math.max(0, attempts - 1)
	);

export interface DispatcherOptions {
	/** Wait before a row whose job lock was busy is tried again (default QUEUE_BUSY_RETRY_MS). */
	busyRetryMs?: number;
	/** Test seam: the job behind a row name (default: the registry). */
	resolve?: (name: string) => Job | undefined;
	/** Test seam: run a job (default: `runJob` under its JobRun lock). */
	run?: (job: Job) => Promise<JobRunResult>;
}

export interface Dispatcher {
	/** Resolves once no look-up and no run is in flight (tests). */
	idle: () => Promise<void>;
	/** The change stream is up (long safety sleep) or down (short one). */
	setStreamUp: (up: boolean) => void;
	stop: () => Promise<void>;
	/** A row may be due at `at` (default now): look again then if that is sooner. */
	wake: (at?: Date) => void;
}

type Outcome = "ok" | "error" | "busy" | "interrupted" | "dropped";

export function startDispatcher(options: DispatcherOptions = {}): Dispatcher {
	const resolve = options.resolve ?? findJob;
	const run = options.run ?? ((job: Job) => runJob(job, "queue"));
	const busyRetryMs = options.busyRetryMs ?? QUEUE_BUSY_RETRY_MS;
	const busy = new Set<string>();
	/** Jobs with rows that this version does not know: their rows wake nobody here. */
	const unknown = new Set<string>();
	const inFlight = new Set<Promise<void>>();
	let streamUp = false;
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | null = null;
	let wakeAt = Number.POSITIVE_INFINITY;
	let looking: Promise<void> | null = null;
	let lookAgain = false;
	/** Earliest wake-up hint received while a look was running. */
	let hint = Number.POSITIVE_INFINITY;
	let claims = 0;
	/** Claim tokens are unique per dispatcher, also within one process (tests). */
	const self = `${INSTANCE_ID}:${crypto.randomUUID().slice(0, 8)}`;

	const count = (job: string, outcome: Outcome, by = 1) =>
		incCounter("hype_job_queue_runs_total", { job, outcome }, by);

	const sleepUntil = (at: number) => {
		if (stopped) {
			return;
		}
		if (timer) {
			clearTimeout(timer);
		}
		wakeAt = at;
		timer = setTimeout(
			() => {
				timer = null;
				wakeAt = Number.POSITIVE_INFINITY;
				look();
			},
			Math.max(0, at - Date.now())
		);
		timer.unref?.();
	};

	const settle = async (
		job: Job,
		token: string,
		rows: ClaimedRow[],
		result: JobRunResult
	) => {
		if (!result.ran) {
			const wait = result.reason === "locked" ? busyRetryMs : 0;
			await returnClaim(token, wait);
			count(job.name, result.reason === "locked" ? "busy" : "interrupted");
			return;
		}
		if (result.status === "ok") {
			await completeClaim(token, rows);
			count(job.name, "ok", rows.length);
			return;
		}
		if (result.status === "interrupted") {
			await returnClaim(token, 0);
			count(job.name, "interrupted");
			return;
		}
		const spent = rows.filter((r) => r.attempts >= QUEUE_MAX_ATTEMPTS);
		const again = rows.filter((r) => r.attempts < QUEUE_MAX_ATTEMPTS);
		const first = again.reduce(
			(min, r) => Math.min(min, r.attempts),
			Number.POSITIVE_INFINITY
		);
		await retryClaim(
			token,
			again.map((r) => r._id),
			result.error,
			retryDelayMs(Number.isFinite(first) ? first : 1)
		);
		count(job.name, "error", again.length);
		const dropped = await deadLetterClaim(
			token,
			spent.map((r) => r._id),
			result.error
		);
		if (dropped > 0) {
			count(job.name, "dropped", dropped);
			log.error({
				action: "job.queue.dead_lettered",
				error: result.error,
				job: job.name,
				keys: spent.map((r) => r.key).slice(0, 20),
			});
			await sendJobAlert({
				job: job.name,
				kind: QUEUE_DROPPED_ALERT,
				lines: [
					`${dropped} delayed run(s) failed ${QUEUE_MAX_ATTEMPTS} times and moved to the dead-letter queue (requeue: POST /api/jobs/${job.name}/dead/requeue); the backstop schedule still covers the records.`,
					`**Keys:** ${spent
						.map((r) => r.key)
						.slice(0, 10)
						.join(", ")}`,
					`**Last error:** ${result.error.slice(0, 500)}`,
					`**Host:** ${INSTANCE_ID}`,
				],
				staff: `${dropped} planned run(s) of this job failed ${QUEUE_MAX_ATTEMPTS} times and were given up. Its regular run still covers them. The reason is in the site's log.`,
				title: `Delayed job dead-lettered: ${job.name}`,
			}).catch(() => undefined);
		}
	};

	const start = (job: Job, token: string, rows: ClaimedRow[]) => {
		busy.add(job.name);
		const runAndSettle = async () => {
			try {
				const result = await run(job);
				await settle(job, token, rows, result);
			} catch (error) {
				// The claim lease runs out and another look claims the rows again.
				log.error({
					action: "job.queue.settle_failed",
					error: error instanceof Error ? error.message : String(error),
					job: job.name,
				});
			}
		};
		const task: Promise<void> = runAndSettle().finally(() => {
			busy.delete(job.name);
			inFlight.delete(task);
			look();
		});
		inFlight.add(task);
	};

	/** Claim the due rows of job `name` and start its run; false when nothing was claimed. */
	const claimAndStart = async (name: string, now: Date): Promise<boolean> => {
		const job = resolve(name);
		if (!job) {
			unknown.add(name);
			const dropped = await dropJobRows(
				name,
				new Date(now.getTime() - QUEUE_UNKNOWN_KEEP_MS)
			);
			if (dropped > 0) {
				log.warn({ action: "job.queue.unknown_job", dropped, job: name });
			}
			return false;
		}
		claims += 1;
		const token = `${self}:${claims}`;
		const lease = (job.timeoutMs ?? DEFAULT_TIMEOUT_MS) + LEASE_MARGIN_MS;
		const rows = await claimDue(name, token, now, lease);
		if (rows.length === 0) {
			return false;
		}
		start(job, token, rows);
		return true;
	};

	/** Claim and start every due job, then sleep until the next row is due. */
	const lookOnce = async () => {
		hint = Number.POSITIVE_INFINITY;
		const now = new Date();
		// Jobs whose due rows another dispatcher claimed first (or that are unknown).
		const skip = new Set<string>();
		for (;;) {
			// biome-ignore lint/performance/noAwaitInLoops: claims are sequential (each look sees the last claim)
			const name = await nextDueName(now, [...busy, ...skip]);
			if (!name || stopped) {
				break;
			}
			if (!(await claimAndStart(name, now))) {
				skip.add(name);
			}
		}
		if (stopped) {
			return;
		}
		const next = await nextWakeAt(now, [...busy, ...unknown]);
		const safety =
			Date.now() + (streamUp ? QUEUE_SAFETY_WAKE_MS : QUEUE_FALLBACK_WAKE_MS);
		sleepUntil(Math.min(next?.getTime() ?? safety, hint, safety));
	};

	function look() {
		// Shutdown started: runs are refused, so claiming would only spin.
		if (stopped || isDraining()) {
			return;
		}
		if (looking) {
			lookAgain = true;
			return;
		}
		looking = (async () => {
			do {
				lookAgain = false;
				try {
					// biome-ignore lint/performance/noAwaitInLoops: one look at a time
					await lookOnce();
				} catch (error) {
					log.error({
						action: "job.queue.look_failed",
						error: error instanceof Error ? error.message : String(error),
					});
					sleepUntil(Date.now() + QUEUE_FALLBACK_WAKE_MS);
				}
			} while (lookAgain && !stopped);
		})().finally(() => {
			looking = null;
		});
	}

	look();

	return {
		idle: async () => {
			while (looking || inFlight.size > 0) {
				// biome-ignore lint/performance/noAwaitInLoops: wait until quiet
				await Promise.allSettled([looking, ...inFlight]);
			}
		},
		setStreamUp: (up) => {
			const wasUp = streamUp;
			streamUp = up;
			if (wasUp && !up) {
				// No wake-ups arrive while the stream is down: shorten the sleep.
				const fallback = Date.now() + QUEUE_FALLBACK_WAKE_MS;
				if (fallback < wakeAt) {
					sleepUntil(fallback);
				}
			}
		},
		stop: async () => {
			stopped = true;
			if (timer) {
				clearTimeout(timer);
				timer = null;
			}
			await Promise.allSettled([looking, ...inFlight]);
		},
		wake: (at) => {
			const when = at ? at.getTime() : Date.now();
			if (looking) {
				// The running look may have read the queue before this row
				// existed: it sleeps no longer than this hint.
				hint = Math.min(hint, when);
				return;
			}
			if (when < wakeAt) {
				if (when <= Date.now()) {
					look();
				} else {
					sleepUntil(when);
				}
			}
		},
	};
}
