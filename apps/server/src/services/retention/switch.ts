// The off switch and the per-run limits of the retention sweep.
//
// RETENTION_MODE (apps/server/.env.schema) is "off" unless set to exactly
// "count" or "delete": a missing, empty or misspelt value keeps it off.
// - off:    the job returns at once and does not read the database.
// - count:  counts per collection what the sweep would delete; writes nothing.
// - delete: deletes in batches, at most RETENTION_MAX_DELETES_PER_RUN rows
//           per collection per run, with a pause between batches.

export const RETENTION_MODES = ["off", "count", "delete"] as const;
export type RetentionMode = (typeof RETENTION_MODES)[number];

/** Fail closed: anything but exactly "count" or "delete" is "off". */
export function parseRetentionMode(value: unknown): RetentionMode {
	return value === "count" || value === "delete" ? value : "off";
}

/** Rows read and deleted per batch. */
export const RETENTION_BATCH_SIZE = 1000;
/** Most rows one run deletes from one collection (ticket replies not counted). */
export const RETENTION_MAX_DELETES_PER_RUN = 100_000;
/**
 * Pause between two deleting batches. Spreads the deletes for the primary,
 * the oplog and the change streams (each API process still reads every
 * deleted chat line from its stream, but publishes none of them:
 * services/chat/live/quiet-delete.ts).
 */
export const RETENTION_BATCH_PAUSE_MS = 250;

export interface RetentionLimits {
	batchSize: number;
	maxPerRun: number;
	pauseMs: number;
}

/** Wait between two deleting batches. */
export const pauseBetweenBatches = (ms: number): Promise<void> =>
	ms > 0
		? new Promise((resolve) => setTimeout(resolve, ms))
		: Promise.resolve();

const clamp = (value: number | undefined, max: number, min: number) =>
	Math.min(max, Math.max(min, Math.floor(value ?? max)));

/** The limits of a run: callers (tests) may lower them, never raise them. */
export function retentionLimits(
	requested: Partial<RetentionLimits> = {}
): RetentionLimits {
	return {
		batchSize: clamp(requested.batchSize, RETENTION_BATCH_SIZE, 1),
		maxPerRun: clamp(requested.maxPerRun, RETENTION_MAX_DELETES_PER_RUN, 0),
		pauseMs: clamp(requested.pauseMs, RETENTION_BATCH_PAUSE_MS, 0),
	};
}
