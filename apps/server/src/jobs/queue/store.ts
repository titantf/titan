// Delayed job queue: the Mongo side. One `DelayedJob` row per (job, key)
// says "run this job at runAt". Scheduling is an upsert (idempotent; a
// second schedule moves runAt), claims are per-row conditional updates (a row
// is claimed by one dispatcher at a time), and `lockedUntil` doubles as "not
// before": a claim lease, a retry back-off or a short wait while the job's
// own lock is busy.
import { DeadJobModel, DelayedJobModel, type mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import { withTransaction } from "@hype/db/lib/tx";

type ObjectId = mongoose.Types.ObjectId;

export interface QueueKey {
	key: string;
	name: string;
}

export interface QueueEntry extends QueueKey {
	runAt: Date;
}

/** A row as claimed: `runAt` at claim time tells whether it was re-armed since. */
export interface ClaimedRow {
	_id: ObjectId;
	attempts: number;
	key: string;
	runAt: Date;
}

const EPOCH = new Date(0);

const allDuplicates = (error: unknown) => {
	const { writeErrors } = error as { writeErrors?: { code?: number }[] };
	return (
		isDuplicateKeyError(error) ||
		(Array.isArray(writeErrors) &&
			writeErrors.length > 0 &&
			writeErrors.every((e) => e.code === 11_000))
	);
};

/**
 * Schedule (or move) delayed runs. A row that is claimed right now keeps its
 * claim: the dispatcher sees the new runAt when the run ends and releases
 * the row instead of deleting it.
 */
export async function scheduleJobs(entries: readonly QueueEntry[]) {
	if (entries.length === 0) {
		return;
	}
	const ops = entries.map(({ key, name, runAt }) => ({
		updateOne: {
			filter: { key, name },
			update: {
				$set: { runAt },
				$setOnInsert: { attempts: 0, lockedUntil: EPOCH },
			},
			upsert: true,
		},
	}));
	try {
		await DelayedJobModel.bulkWrite(ops, { ordered: false });
	} catch (error) {
		// Two writers upserted the same new row: the row exists now, so the
		// same writes apply as plain updates.
		if (!allDuplicates(error)) {
			throw error;
		}
		await DelayedJobModel.bulkWrite(ops, { ordered: false });
	}
}

/**
 * Ask for a run at `runAt` at the latest (event triggers). Unlike
 * `scheduleJobs`, a later request never postpones a pending row, so a steady
 * stream of events cannot starve the job. A row that is claimed right now is
 * re-armed for `runAt` instead: the running sweep may have read its records
 * before this event committed, so it runs once more after it ends.
 */
export async function triggerJobs(entries: readonly QueueEntry[]) {
	if (entries.length === 0) {
		return;
	}
	// An update pipeline (the new runAt depends on the row), through the
	// driver: Mongoose does not cast pipelines in bulkWrite.
	const ops = entries.map(({ key, name, runAt }) => ({
		updateOne: {
			filter: { key, name },
			update: [
				{
					$set: {
						attempts: { $ifNull: ["$attempts", 0] },
						createdAt: { $ifNull: ["$createdAt", "$$NOW"] },
						lockedUntil: { $ifNull: ["$lockedUntil", EPOCH] },
						runAt: {
							$cond: [
								{ $eq: [{ $type: "$lockedBy" }, "string"] },
								runAt,
								{ $min: ["$runAt", runAt] },
							],
						},
						updatedAt: "$$NOW",
					},
				},
			],
			upsert: true,
		},
	}));
	try {
		await DelayedJobModel.collection.bulkWrite(ops, { ordered: false });
	} catch (error) {
		if (!allDuplicates(error)) {
			throw error;
		}
		await DelayedJobModel.collection.bulkWrite(ops, { ordered: false });
	}
}

/** Drop delayed runs that are no longer due (the record closed or went away). */
export async function cancelJobs(keys: readonly QueueKey[]) {
	if (keys.length === 0) {
		return;
	}
	await DelayedJobModel.bulkWrite(
		keys.map(({ key, name }) => ({ deleteOne: { filter: { key, name } } })),
		{ ordered: false }
	);
}

/** The job of the earliest row due at `now` (unclaimed), skipping `busy` jobs. */
export async function nextDueName(
	now: Date,
	busy: readonly string[]
): Promise<string | null> {
	const row = await DelayedJobModel.findOne({
		lockedUntil: { $lte: now },
		name: { $nin: busy },
		runAt: { $lte: now },
	})
		.sort({ runAt: 1 })
		.select({ name: 1 })
		.lean();
	return row?.name ?? null;
}

/**
 * When the dispatcher must look again: the earliest runAt of a free row of
 * a job that is not running here, or the earliest end of a claim, back-off
 * or wait. Null when the queue is empty.
 */
export async function nextWakeAt(
	now: Date,
	busy: readonly string[]
): Promise<Date | null> {
	const [free, held] = await Promise.all([
		DelayedJobModel.findOne({
			lockedUntil: { $lte: now },
			name: { $nin: busy },
		})
			.sort({ runAt: 1 })
			.select({ runAt: 1 })
			.lean(),
		DelayedJobModel.findOne({ lockedUntil: { $gt: now } })
			.sort({ lockedUntil: 1 })
			.select({ lockedUntil: 1 })
			.lean(),
	]);
	const times = [free?.runAt, held?.lockedUntil].filter(
		(t): t is Date => t instanceof Date
	);
	return times.length > 0
		? new Date(Math.min(...times.map((t) => t.getTime())))
		: null;
}

/**
 * Claim every row of job `name` due at `now` under `token` (one run covers
 * them all: each job is a sweep over everything due). Each row is claimed by
 * a conditional update, so two dispatchers never claim the same row.
 */
export async function claimDue(
	name: string,
	token: string,
	now: Date,
	leaseMs: number
): Promise<ClaimedRow[]> {
	await DelayedJobModel.updateMany(
		{ lockedUntil: { $lte: now }, name, runAt: { $lte: now } },
		{
			$inc: { attempts: 1 },
			$set: {
				lockedBy: token,
				lockedUntil: new Date(now.getTime() + leaseMs),
			},
		}
	);
	return await DelayedJobModel.find({ lockedBy: token })
		.select({ attempts: 1, key: 1, runAt: 1 })
		.lean<ClaimedRow[]>();
}

/**
 * The run covered the claimed rows: delete each one, unless it was re-armed
 * meanwhile (runAt moved), in which case it is released for its new time.
 */
export async function completeClaim(
	token: string,
	rows: readonly ClaimedRow[]
) {
	if (rows.length === 0) {
		return;
	}
	await DelayedJobModel.bulkWrite(
		rows.flatMap(({ _id, runAt }) => [
			{ deleteOne: { filter: { _id, lockedBy: token, runAt } } },
			{
				updateOne: {
					filter: { _id, lockedBy: token },
					update: {
						$set: { attempts: 0, lockedUntil: EPOCH },
						$unset: { lastError: 1, lockedBy: 1 },
					},
				},
			},
		]),
		{ ordered: true }
	);
}

/**
 * Hand the claimed rows back without counting the attempt (the job's lock
 * was busy, or shutdown interrupted the run): claimable again after `delayMs`.
 */
export async function returnClaim(token: string, delayMs: number) {
	await DelayedJobModel.updateMany(
		{ lockedBy: token },
		{
			$inc: { attempts: -1 },
			$set: { lockedUntil: new Date(Date.now() + delayMs) },
			$unset: { lockedBy: 1 },
		}
	);
}

/** Retry the claimed rows after `delayMs` (the run failed). */
export async function retryClaim(
	token: string,
	rowIds: readonly ObjectId[],
	error: string,
	delayMs: number
) {
	if (rowIds.length === 0) {
		return;
	}
	await DelayedJobModel.updateMany(
		{ _id: { $in: rowIds }, lockedBy: token },
		{
			$set: {
				lastError: error.slice(0, 2000),
				lockedUntil: new Date(Date.now() + delayMs),
			},
			$unset: { lockedBy: 1 },
		}
	);
}

/**
 * Move claimed rows to the dead-letter collection (too many failed attempts).
 * One transaction: a row leaves the queue only together with its dead letter,
 * so a failed run is never dropped. Returns the rows moved.
 */
export async function deadLetterClaim(
	token: string,
	rowIds: readonly ObjectId[],
	error: string
): Promise<number> {
	if (rowIds.length === 0) {
		return 0;
	}
	return await withTransaction(async (session) => {
		const rows = await DelayedJobModel.find({
			_id: { $in: rowIds },
			lockedBy: token,
		})
			.session(session)
			.lean();
		if (rows.length === 0) {
			return 0;
		}
		const failedAt = new Date();
		await DeadJobModel.bulkWrite(
			rows.map((row) => ({
				updateOne: {
					filter: { key: row.key, name: row.name },
					update: {
						$inc: { deaths: 1 },
						$set: {
							attempts: row.attempts,
							failedAt,
							lastError: error.slice(0, 2000),
							runAt: row.runAt,
						},
					},
					upsert: true,
				},
			})),
			{ ordered: true, session }
		);
		const { deletedCount } = await DelayedJobModel.deleteMany(
			{ _id: { $in: rows.map((r) => r._id) }, lockedBy: token },
			{ session }
		);
		return deletedCount;
	});
}

/**
 * Put the dead letters of job `name` back in the queue, due now (staff
 * requeue). One transaction: a dead letter leaves only with its new queue row.
 */
export async function requeueDead(name: string, now = new Date()) {
	return await withTransaction(async (session) => {
		const dead = await DeadJobModel.find({ name }).session(session).lean();
		if (dead.length === 0) {
			return 0;
		}
		await DelayedJobModel.bulkWrite(
			dead.map(({ key }) => ({
				updateOne: {
					filter: { key, name },
					update: {
						$set: { runAt: now },
						$setOnInsert: { attempts: 0, lockedUntil: EPOCH },
					},
					upsert: true,
				},
			})),
			{ ordered: true, session }
		);
		const { deletedCount } = await DeadJobModel.deleteMany(
			{ _id: { $in: dead.map((d) => d._id) } },
			{ session }
		);
		return deletedCount;
	});
}

/** Delete the rows of a job that is not registered (renamed or removed) that were due before `dueBefore`. */
export async function dropJobRows(name: string, dueBefore: Date) {
	const { deletedCount } = await DelayedJobModel.deleteMany({
		name,
		runAt: { $lt: dueBefore },
	});
	return deletedCount;
}

export interface QueueSummary {
	/** Earliest runAt among the rows. */
	nextRunAt: Date | null;
	/** Rows waiting (due or not). */
	pending: number;
	/** Rows that failed at least once and wait for a retry. */
	retrying: number;
}

/** Dead letters per job (GET /api/jobs, /metrics). */
export async function deadCounts(): Promise<Map<string, number>> {
	const rows = await DeadJobModel.aggregate<{ _id: string; n: number }>([
		{ $group: { _id: "$name", n: { $sum: 1 } } },
	]);
	return new Map(rows.map((r) => [r._id, r.n]));
}

/** Per-job queue state (GET /api/jobs, /metrics). */
export async function queueSummaries(): Promise<Map<string, QueueSummary>> {
	const rows = await DelayedJobModel.aggregate<{
		_id: string;
		nextRunAt: Date | null;
		pending: number;
		retrying: number;
	}>([
		{
			$group: {
				_id: "$name",
				nextRunAt: { $min: "$runAt" },
				pending: { $sum: 1 },
				retrying: {
					$sum: { $cond: [{ $ifNull: ["$lastError", false] }, 1, 0] },
				},
			},
		},
	]);
	return new Map(
		rows.map((r) => [
			r._id,
			{ nextRunAt: r.nextRunAt, pending: r.pending, retrying: r.retrying },
		])
	);
}
