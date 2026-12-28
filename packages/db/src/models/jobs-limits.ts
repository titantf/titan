// Core package: the scheduler's JobRun rows and the rate limiter's windows.
// Split out of ./core, which re-exports them.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

/* -------------------------------------------------------------------------- */
/* JobRun — distributed lock + last-run bookkeeping for scheduled jobs.        */
/* -------------------------------------------------------------------------- */
const jobRunSchema = new Schema(
	{
		/**
		 * Last alert sent per kind ("failure", or a job's own `ctx.alert` kind):
		 * the debounce shared by every replica and restart (jobs/alert.ts).
		 */
		alerts: { of: Date, type: Map },
		/** Duration of the last finished run (ms). */
		lastDurationMs: { type: Number },
		lastError: { type: String },
		/** End of the last failed run; the last run failed if it is lastFinishedAt. */
		lastErrorAt: { type: Date },
		lastFinishedAt: { type: Date },
		lastRunAt: { type: Date },
		/** Schedule slot of the last cron run (one run per slot across replicas). */
		lastSlot: { type: Date },
		lastStatus: {
			enum: ["running", "ok", "error", "interrupted"],
			type: String,
		},
		/**
		 * End of the last successful run (overdue detection, /healthz). Of a
		 * `catchUp` job its start: the slots up to then are done.
		 */
		lastSuccessAt: { type: Date },
		lockedBy: { type: String },
		lockedUntil: { default: () => new Date(0), type: Date },
		name: { required: true, type: String, unique: true },
		/** How far the job has read its source; the job moves it on success. */
		position: { type: Date },
		runCount: { default: 0, type: Number },
		/** The job's schedule when jobs/late-jobs.ts last looked. */
		schedule: { type: String },
		/** Since when, if it changed: no run was due on it before (#2877). */
		scheduleSince: { type: Date },
		/** The same as `alerts` for the posts in the staff tickets channel. */
		staffAlerts: { of: Date, type: Map },
	},
	{ collection: "job_runs", timestamps: true }
);

export const JobRunModel = defineModel("JobRun", jobRunSchema);
export type JobRun = InferSchemaType<typeof jobRunSchema>;

/* -------------------------------------------------------------------------- */
/* RateLimit — fixed-window counters; documents expire at `resetAt` (TTL).     */
/* -------------------------------------------------------------------------- */
const rateLimitSchema = new Schema(
	{
		count: { default: 0, type: Number },
		key: { required: true, type: String, unique: true },
		resetAt: { required: true, type: Date },
	},
	{ collection: "rate_limits", versionKey: false }
);
rateLimitSchema.index({ resetAt: 1 }, { expireAfterSeconds: 0 });

export const RateLimitModel = defineModel("RateLimit", rateLimitSchema);
export type RateLimit = InferSchemaType<typeof rateLimitSchema>;
