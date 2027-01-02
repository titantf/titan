// Works off one claimed bulk job (#1721), group by group. A group is one
// transaction: the openings, what they gave and the job's own counters are
// saved together or not at all, so a crash, a retry or a second worker can
// neither open a chest twice nor lose what one gave.
import {
	BULK_FAULT_CODE,
	type BulkFailure,
	bulkLeftCount,
} from "@hype/contracts/bulk-jobs";
import { mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import type { Owner } from "../inventory/items";
import { autoMayGoOn } from "./auto";
import { addOpened } from "./auto-opened";
import {
	backOff,
	LostClaim,
	loadHeld,
	othersWait,
	ownerOfJob,
	release,
	saveStep,
} from "./claims";
import { bestDrop, saveDrops, stored, tallyDrops } from "./drops";
import { handlerOf } from "./handlers";
import { finishJob, GIVE_UP_AFTER, PAY_EVERY, payDue } from "./pay";
import type { BulkHandler, BulkJobRow, BulkPicker, BulkResult } from "./types";

/** A job that worked this long lets a waiting one go first. */
const TURN_MS = 10_000;
/** Failed tries, about four minutes of them, after which a thing is skipped. */
const SKIP_AFTER = 8;
/** The same once the job skipped one like that before. */
const SKIP_NEXT_AFTER = 3;
/** What the result says about a thing our side could not work on. */
const FAULT = {
	code: BULK_FAULT_CODE,
	message: "Something went wrong on our side. Nothing was used up.",
};

export interface WorkOptions {
	/** Gets the openings of every saved group (a job the page waits for). */
	onResults?: (results: BulkResult[]) => void;
	/** Aborted: the job is let go after the group it is on. */
	signal?: AbortSignal;
}

interface Work extends WorkOptions {
	claim: BulkJobRow;
	handler: BulkHandler;
	owner: Owner;
	pick: BulkPicker;
	turnEnds: number;
}

/** One group in one transaction, or an error and nothing of it is kept. */
async function workUnits(work: Work, units: readonly string[]): Promise<void> {
	const { claim, handler, owner } = work;
	const { after, results } = await withTransaction(async (session) => {
		// Read in here: a repeated transaction must count from what is saved.
		const job = await loadHeld(claim, session);
		const worked = await handler.work(job, owner, units, session);
		const drops = tallyDrops(worked.gains);
		await saveDrops(job._id, drops, session);
		await saveStep(
			claim,
			{
				$inc: {
					done: units.length,
					unpaid: handler.paid ? units.length : 0,
				},
				$set: {
					best: stored(bestDrop(job.best, drops)),
					...(job.autoAt
						? {
								runBest: stored(bestDrop(job.runBest ?? null, drops)),
								runFrom: stored(addOpened(job.runFrom ?? [], worked.gains)),
							}
						: {}),
					tries: 0,
					...(worked.detail ? { detail: stored(worked.detail) } : {}),
				},
			},
			session
		);
		return { after: worked.after, results: worked.results ?? [] };
	});
	work.onResults?.(results);
	await after?.();
}

function withFailure(
	failed: readonly BulkFailure[],
	{ code, message }: { code: string; message: string }
): BulkFailure[] {
	const known = failed.some((row) => row.code === code);
	return known
		? failed.map((row) =>
				row.code === code ? { ...row, count: row.count + 1 } : row
			)
		: [...failed, { code, count: 1, message }];
}

/**
 * Skips one thing for good and keeps the reason. A refusal is an answer, so
 * the count of failed tries starts again; after trouble it goes on (`tries`).
 */
async function skipUnit(
	{ claim, handler }: Work,
	unit: string,
	error: { code: string; message: string },
	tries = 0
): Promise<void> {
	const job = await loadHeld(claim);
	const detail = await handler.skipped?.(job, unit, error);
	await saveStep(claim, {
		// Only a chest or a run has an id; a card set is only a number.
		...(mongoose.isObjectIdOrHexString(unit)
			? { $push: { failedIds: new mongoose.Types.ObjectId(unit) } }
			: {}),
		// The whole list: the live stream looks for the field by its name.
		$set: {
			failed: withFailure(job.failed, error),
			tries,
			...(detail ? { detail: stored(detail) } : {}),
		},
	});
}

/**
 * The next group. When one of it is refused nothing of the group is kept, so
 * its members go one by one: the refused ones are skipped with their reason.
 */
async function workGroup(work: Work, units: readonly string[]): Promise<void> {
	const { handler } = work;
	try {
		await workUnits(work, units);
		return;
	} catch (error) {
		if (!handler.refused(error)) {
			throw error;
		}
		const [only] = units;
		if (units.length === 1 && only !== undefined) {
			await skipUnit(work, only, error);
			return;
		}
	}
	for (const unit of units) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: each one is its own transaction, in order
			await workUnits(work, [unit]);
		} catch (error) {
			if (!handler.refused(error)) {
				throw error;
			}
			await skipUnit(work, unit, error);
		}
	}
}

function logFault(claim: BulkJobRow, error: unknown): void {
	logEvent(
		"error",
		{
			action: "bulk_jobs.group_failed",
			jobId: String(claim._id),
			kind: claim.kind,
		},
		error
	);
}

/** Whether `job` failed often enough to go on without its next thing. */
const mustSkip = (job: BulkJobRow): boolean =>
	job.tries >=
	(job.failed.some(({ code }) => code === BULK_FAULT_CODE)
		? SKIP_NEXT_AFTER
		: SKIP_AFTER);

/**
 * Works on `units`. Trouble goes up, for a later try; when it stays, the one
 * thing it is down to by then is skipped, so it cannot hold up the rest.
 */
async function workOrSkip(
	work: Work,
	job: BulkJobRow,
	units: readonly string[]
): Promise<void> {
	try {
		await workGroup(work, units);
	} catch (error) {
		const [only] = units;
		if (
			error instanceof LostClaim ||
			units.length > 1 ||
			only === undefined ||
			!mustSkip(job)
		) {
			throw error;
		}
		logFault(work.claim, error);
		// A commit whose answer got lost did go through after all.
		if ((await loadHeld(work.claim)).done === job.done) {
			await skipUnit(work, only, FAULT, job.tries + 1);
		}
	}
}

/** One step of the job; false when this worker is through with it. */
async function step(work: Work): Promise<boolean> {
	const { claim, handler, pick, signal, turnEnds } = work;
	const job = await loadHeld(claim);
	// Payment that keeps failing: go on below, where the job can end.
	if (job.unpaid >= PAY_EVERY && job.tries < GIVE_UP_AFTER) {
		await payDue(claim);
		return true;
	}
	const left = bulkLeftCount(job);
	if (left === 0) {
		await finishJob(claim, "done");
		return false;
	}
	if (job.stopping || !(await autoMayGoOn(job))) {
		await finishJob(claim, "stopped");
		return false;
	}
	if (signal?.aborted || (Date.now() > turnEnds && (await othersWait(job)))) {
		await release(claim);
		return false;
	}
	if (job.tries >= GIVE_UP_AFTER) {
		// Nothing goes through: the player keeps the rest and can press again.
		await finishJob(claim, "stopped");
		return false;
	}
	// After trouble one by one, so what works is not held up by what does not.
	const size = job.tries > 0 ? 1 : handler.groupSize;
	const units = await pick(job, Math.min(size, left));
	if (units.length === 0) {
		await finishJob(claim, "stopped");
		return false;
	}
	await workOrSkip(work, job, units);
	return true;
}

async function workOff(claim: BulkJobRow, options: WorkOptions): Promise<void> {
	const handler = handlerOf(claim.kind);
	const owner = await ownerOfJob(claim.userId);
	if (!(handler && owner)) {
		// Without a game profile there is nobody to open for.
		await finishJob(claim, "stopped");
		return;
	}
	const work: Work = {
		...options,
		claim,
		handler,
		owner,
		pick: handler.picker(owner),
		turnEnds: Date.now() + TURN_MS,
	};
	let more = true;
	while (more) {
		// biome-ignore lint/performance/noAwaitInLoops: the groups of one job go in order
		more = await step(work);
	}
}

/**
 * Works on a claimed job until it ended, its turn is over or a group failed.
 * Never throws: a failed group is tried again later, by whoever claims next.
 */
export async function workJob(
	claim: BulkJobRow,
	options: WorkOptions = {}
): Promise<void> {
	try {
		await workOff(claim, options);
	} catch (error) {
		if (error instanceof LostClaim) {
			return;
		}
		logFault(claim, error);
		// When this fails too, the claim runs out and the job goes on after it.
		await backOff(claim).catch(() => undefined);
	}
}
