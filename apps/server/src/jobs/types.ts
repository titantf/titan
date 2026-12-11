/**
 * What started a run: its backstop schedule, POST /api/jobs/:name/run, or the
 * delayed job queue (a record's due time or an event trigger, ./live.ts).
 */
export type JobTrigger = "cron" | "manual" | "queue";

export interface JobContext {
	/**
	 * Something needs staff: logged at warn level (`action: "job.alert"`) and
	 * posted to JOBS_ALERT_WEBHOOK_URL, at most once per hour per job and
	 * `kind` across replicas (jobs/alert.ts). `kind`: lower-case kebab.
	 */
	alert: (
		kind: string,
		message: string,
		data?: Record<string, unknown>
	) => Promise<void>;
	log: (message: string, data?: Record<string, unknown>) => void;
	name: string;
	/** Aborted when the lock timeout elapses: check it in long loops. */
	signal: AbortSignal;
	startedAt: Date;
	trigger: JobTrigger;
}

export interface Job {
	/** Unique, kebab-case. Also the URL segment for POST /api/jobs/:name/run. */
	name: string;
	run: (ctx: JobContext) => Promise<unknown>;
	/**
	 * 5/6-field cron expression, evaluated in UTC. For jobs the queue runs at
	 * exact times this is the slow backstop sweep.
	 */
	schedule: string;
	/** Lock duration / soft timeout. Default 10 minutes. */
	timeoutMs?: number;
}

/** Identity helper for typed job definitions. */
export const defineJob = (job: Job): Job => job;
