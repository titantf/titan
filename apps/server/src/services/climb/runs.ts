// The Climb: runs from `start` to `finish`, and the bests they raise.
//
// `start` issues a run on a tower the server picks (the day's own seed on a
// daily run, a fresh random one on a free climb). `finish` takes the steps
// the climber pressed and when, replays them through the shared engine
// (`@hype/contracts/climb-replay`) and stores only what the replay says. The
// client's own floor count is never read. A run closes once: the update on
// `status: "open"` is the exactly-once guard, so a replayed finish is a 409.
import type {
	ClimbClass,
	ClimbFinishInput,
	ClimbFinishResult,
	ClimbRunView,
	ClimbStartInput,
} from "@hype/contracts/climb";
import type { ReplayResult } from "@hype/contracts/climb-replay";
import {
	acceptDailyDay,
	CLIMB_LIMITS,
	replayClimb,
	runSeed,
} from "@hype/contracts/climb-replay";
import { ClimbBestModel, ClimbRunModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import {
	dayClosed,
	replayRejected,
	runExpired,
	runFinished,
	runNotFound,
	runNotYours,
} from "./errors";

/** The all-time board's `day` (daily towers count from 1). */
export const ALL_TIME = 0;

const { ObjectId } = mongoose.Types;

/** A uniformly random 32-bit tower seed from the platform's CSPRNG. */
function freshSeed(): number {
	return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

export async function startRun(
	userId: string,
	input: ClimbStartInput,
	now: Date = new Date()
): Promise<ClimbRunView> {
	let day: number | null = null;
	if (input.mode === "daily") {
		day = acceptDailyDay(input.day, now);
		if (day === null) {
			throw dayClosed(input.day);
		}
	}
	const run = await ClimbRunModel.create({
		day,
		mode: input.mode,
		seed: runSeed(day, freshSeed()),
		startedAt: now,
		userId: new ObjectId(userId),
	});
	return {
		day,
		id: run._id.toHexString(),
		mode: input.mode,
		seed: run.seed,
		startedAt: run.startedAt.toISOString(),
	};
}

type Counted = Extract<ReplayResult, { ok: true }>;
type Verdict = Counted | { ok: false; reason: string };

/**
 * Why the steps cannot stand, or what they climbed: an expired run, a climb
 * longer than the wall time since `start`, or a replay refusal.
 */
function judge(
	run: { seed: number; startedAt: Date },
	steps: ClimbFinishInput["steps"],
	now: Date
): Verdict {
	const wallMs = now.getTime() - run.startedAt.getTime();
	if (wallMs > CLIMB_LIMITS.runTtlMs) {
		return { ok: false, reason: "expired" };
	}
	const lastAt = steps.at(-1)?.at ?? 0;
	if (lastAt > wallMs + CLIMB_LIMITS.lateStartMs) {
		return { ok: false, reason: "too-long" };
	}
	return replayClimb(run.seed, steps);
}

/**
 * Raises the player's best on one board when `floor` beats it (a tie keeps
 * the earlier run). True when the stored best changed.
 */
async function raiseBest(
	userId: mongoose.Types.ObjectId,
	day: number,
	best: {
		cls: ClimbClass;
		coins: number;
		floor: number;
		reachedAt: Date;
		runId: unknown;
	}
): Promise<boolean> {
	if (best.floor < 1) {
		return false;
	}
	try {
		const res = await ClimbBestModel.updateOne(
			{ day, floor: { $lt: best.floor }, userId },
			{ $set: best },
			{ upsert: true }
		);
		return res.modifiedCount + res.upsertedCount > 0;
	} catch (error) {
		// The row exists with an equal or higher floor: the upsert's insert lost.
		if (isDuplicateKeyError(error)) {
			return false;
		}
		throw error;
	}
}

async function bestOn(userId: mongoose.Types.ObjectId, day: number) {
	const row = await ClimbBestModel.findOne({ day, userId })
		.select({ cls: 1, floor: 1 })
		.lean<{ cls: ClimbClass; floor: number }>();
	return row ? { cls: row.cls, floor: row.floor } : null;
}

export async function finishRun(
	userId: string,
	runId: string,
	input: ClimbFinishInput,
	now: Date = new Date()
): Promise<ClimbFinishResult> {
	if (!mongoose.isValidObjectId(runId)) {
		throw runNotFound();
	}
	const run = await ClimbRunModel.findById(runId).lean();
	if (!run) {
		throw runNotFound();
	}
	if (run.userId.toHexString() !== userId) {
		throw runNotYours();
	}
	if (run.status !== "open") {
		throw runFinished();
	}
	const verdict = judge(run, input.steps, now);
	const closed = await ClimbRunModel.updateOne(
		{ _id: run._id, status: "open" },
		{
			$set: verdict.ok
				? {
						cls: input.cls,
						coins: verdict.coins,
						finishedAt: now,
						floor: verdict.floor,
						status: "done",
					}
				: {
						cls: input.cls,
						finishedAt: now,
						rejectedFor: verdict.reason,
						status: "rejected",
					},
		}
	);
	if (closed.modifiedCount === 0) {
		throw runFinished();
	}
	if (!verdict.ok) {
		throw verdict.reason === "expired"
			? runExpired()
			: replayRejected(verdict.reason);
	}
	const best = {
		cls: input.cls,
		coins: verdict.coins,
		floor: verdict.floor,
		reachedAt: now,
		runId: run._id,
	};
	// A free run has no day, so it counts on the all-time board only.
	const day = run.day ?? null;
	const raised = await Promise.all([
		raiseBest(run.userId, ALL_TIME, best),
		day === null ? false : raiseBest(run.userId, day, best),
	]);
	const [allTime, daily] = await Promise.all([
		bestOn(run.userId, ALL_TIME),
		day === null ? null : bestOn(run.userId, day),
	]);
	return {
		allTime,
		coins: verdict.coins,
		daily,
		death: verdict.death,
		floor: verdict.floor,
		newBest: raised.some(Boolean),
	};
}
