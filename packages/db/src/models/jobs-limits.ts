// Core package: the scheduler's JobRun rows and the rate limiter's windows.
// Split out of ./core, which re-exports them.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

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
		lastFinishedAt: { type: Date },
		lastRunAt: { type: Date },
		/** Schedule slot of the last cron run (one run per slot across replicas). */
		lastSlot: { type: Date },
		lastStatus: {
			enum: ["running", "ok", "error", "interrupted"],
			type: String,
		},
		/** End of the last successful run (overdue detection, /healthz). */
		lastSuccessAt: { type: Date },
		lockedBy: { type: String },
		lockedUntil: { default: () => new Date(0), type: Date },
		name: { required: true, type: String, unique: true },
		runCount: { default: 0, type: Number },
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
