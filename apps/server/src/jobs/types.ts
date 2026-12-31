/**
 * What started a run: its backstop schedule, POST /api/jobs/:name/run, the
 * delayed job queue (a record's due time or an event trigger, ./live.ts), or
 * the scheduler starting (`Job.runOnStart`).
 */
export type JobTrigger = "cron" | "manual" | "queue" | "start";

export interface JobContext {
	/**
	 * Something needs staff: logged at warn level (`action: "job.alert"`) and
	 * posted in the staff tickets channel, at most once a day per job and
	 * `kind` across replicas, and to JOBS_ALERT_WEBHOOK_URL when it is set,
	 * once an hour (jobs/alert.ts). `kind`: lower-case kebab. `once`: the job
	 * says this one time only, so it is always posted.
	 */
	alert: (
		kind: string,
		message: string,
		data?: Record<string, unknown>,
		options?: { once?: boolean }
	) => Promise<void>;
	log: (message: string, data?: Record<string, unknown>) => void;
	name: string;
	/** Aborted when the lock timeout elapses: check it in long loops. */
	signal: AbortSignal;
	/**
	 * The scheduled time a cron run is for: long before `startedAt` when the
	 * run makes up a missed one (`Job.catchUp`). Not set for other triggers.
	 */
	slot?: Date;
	startedAt: Date;
	trigger: JobTrigger;
}

export interface Job {
	/**
	 * Daily and weekly jobs that pay, reset or post for a day: a scheduled run
	 * that was missed, cut off or failed is made up for within minutes, not at
	 * the next slot (./catch-up.ts). The job must have its effect once however
	 * often it runs.
	 */
	catchUp?: boolean;
	/** Unique, kebab-case. Also the URL segment for POST /api/jobs/:name/run. */
	name: string;
	/**
	 * Start at second 0 of the scheduled minute, not at the job's own second
	 * (./spread.ts): only for jobs that open or close something for players at
	 * an exact time. All of them ask the database at the same moment.
	 */
	onTheMinute?: boolean;
	/**
	 * What staff read when a run did a part of its work and `failed` in its
	 * result is above 0 (./part-failed.ts), at most once a day: plain words, no
	 * player ids, and whether it tries again. Log the reason where it fails.
	 */
	partFailed?: string;
	/**
	 * Run the slot again when a shutdown (each deploy) cut its run off, instead
	 * of waiting for the next slot (`resumeRuns`, ./runner.ts): for jobs that
	 * run every few hours or more rarely. Only for a job that may stop at any
	 * point and start over: nothing is paid, posted or told a second time.
	 * A run of the delayed job queue needs no `resume`: its rows wait there.
	 */
	resume?: boolean;
	run: (ctx: JobContext) => Promise<unknown>;
	/**
	 * Also run once when the scheduler starts (each deploy), under the same
	 * lock: for cheap idempotent syncs a deploy should not leave stale until
	 * the next slot. Only a few of them run at the same time (./start.ts).
	 */
	runOnStart?: boolean;
	/**
	 * 5/6-field cron expression, evaluated in UTC. For jobs the queue runs at
	 * exact times this is the slow backstop sweep. With 5 fields a run starts up
	 * to 59 seconds into the minute (./spread.ts), except with `onTheMinute`.
	 */
	schedule: string;
	/**
	 * Lock duration / soft timeout. Default 10 minutes. A run that is still
	 * busy then counts as failed, also when it returns early on `ctx.signal`.
	 */
	timeoutMs?: number;
	/**
	 * Works until `timeoutMs` on purpose, and the next run goes on where this
	 * one stopped: such a run is a success.
	 */
	untilLimit?: boolean;
}

/** Identity helper for typed job definitions. */
export const defineJob = (job: Job): Job => job;
