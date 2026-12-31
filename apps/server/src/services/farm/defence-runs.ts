// Farm defence: runs from `start` to `finish`, the bests they raise and the
// goals of the daily challenge they pay.
//
// `start` issues a run with waves the server picks (the day's own on a daily
// run, the row's own on a raid, fresh random ones on a free run). `finish`
// takes what the player did
// and when, plays it again through the shared engine
// (`@hype/contracts/farm-defence-engine`) and stores only what that says. The
// client's own wave count is never read.
//
// Exactly once: a run closes on `status: "open"`, in the transaction that pays
// it, so a repeated finish is a 409. A goal is paid by the run that first
// raises the player's best of that day past it, in the same transaction as the
// best, so a second good run on the day pays nothing again.
import type {
	DefenceBest,
	DefenceFinishInput,
	DefenceFinishResult,
	DefenceRunView,
	DefenceStartInput,
} from "@hype/contracts/farm-defence";
import {
	type DefenceReplay,
	replayDefence,
} from "@hype/contracts/farm-defence-engine";
import {
	acceptDefenceDay,
	DEFENCE,
	DEFENCE_GOALS,
	DEFENCE_LIMITS,
	defenceDaySeed,
	defenceTwist,
	goalsReached,
} from "@hype/contracts/farm-defence-rules";
import { raidSeed } from "@hype/contracts/farm-raid-rules";
import { FarmDefenceBestModel, FarmDefenceRunModel, mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { applyDeltas } from "@hype/db/lib/wallet";

import { grantArcadePlay } from "../arcade/play-reward";
import type { FarmCtx } from "./context";
import {
	dayClosed,
	replayRejected,
	runExpired,
	runFinished,
	runNotFound,
	runNotYours,
} from "./defence-errors";
import { FARM_ERRORS } from "./errors";
import { loadPlot, type ObjectId, savePlot, toObjectId } from "./plot";
import { countRaidRun, raidToDefend } from "./raids";
import { FAIR_RNG, type FarmRng, rollSeed } from "./rolls";
import { claimWeeklyCredits } from "./weekly-pay";

/** The all-time board's `day` (daily challenges count from 1). */
export const ALL_TIME = 0;

const TICK_MS = 1000 / DEFENCE.ticksPerSecond;

export interface DefenceOptions {
	now?: Date;
	rng?: FarmRng;
}

/** Uniformly random waves from the platform's CSPRNG. */
const freshSeed = (): number =>
	crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;

/** What a run is fought on: its day and its waves, and the raid it is for. */
async function groundOf(
	userId: ObjectId,
	input: DefenceStartInput,
	now: Date
): Promise<{
	day: number | null;
	guildId?: ObjectId;
	raidId?: ObjectId;
	seed: number;
}> {
	if (input.mode === "free") {
		return { day: null, seed: freshSeed() };
	}
	if (input.mode === "raid") {
		const { guildId, raid } = await raidToDefend(userId, input.day, now);
		const { _id: raidId, day, row } = raid;
		return { day, guildId, raidId, seed: raidSeed(day, row) };
	}
	const day = acceptDefenceDay(input.day, now);
	if (day === null) {
		throw dayClosed(input.day);
	}
	return { day, seed: defenceDaySeed(day) };
}

export async function startDefence(
	userId: string,
	input: DefenceStartInput,
	{ now = new Date() }: DefenceOptions = {}
): Promise<DefenceRunView> {
	const player = toObjectId(userId);
	const ground = await groundOf(player, input, now);
	const run = await FarmDefenceRunModel.create({
		...ground,
		mode: input.mode,
		startedAt: now,
		userId: player,
	});
	return {
		day: ground.day,
		id: run._id.toHexString(),
		mode: input.mode,
		seed: run.seed,
		startedAt: run.startedAt.toISOString(),
	};
}

type Verdict =
	| Extract<DefenceReplay, { ok: true }>
	| { ok: false; reason: string };

/**
 * Why the orders cannot stand, or what they held: an expired run, a fight
 * longer than the wall time since `start`, or a replay refusal.
 */
function judge(
	run: { day?: number | null; seed: number; startedAt: Date },
	{ orders, ticks }: DefenceFinishInput,
	now: Date
): Verdict {
	const wallMs = now.getTime() - run.startedAt.getTime();
	if (wallMs > DEFENCE_LIMITS.runTtlMs) {
		return { ok: false, reason: "expired" };
	}
	if (ticks * TICK_MS > wallMs + DEFENCE_LIMITS.lateStartMs) {
		return { ok: false, reason: "too-long" };
	}
	return replayDefence(run.seed, defenceTwist(run.day ?? null), orders, ticks);
}

const refusal = (reason: string) =>
	reason === "expired" ? runExpired() : replayRejected(reason);

/**
 * Raises the player's best on one board when the run beats it: more waves, or
 * as many with more robots destroyed (a tie keeps the earlier run). Two runs
 * that finish at once write the same row, so one transaction runs again and
 * sees the other's result.
 */
async function raiseBest(
	ctx: FarmCtx,
	run: { _id: ObjectId; userId: ObjectId },
	day: number,
	result: DefenceBest
): Promise<{ before: number; raised: boolean }> {
	const { _id: runId, userId } = run;
	const held = await FarmDefenceBestModel.findOne({ day, userId })
		.select({ destroyed: 1, waves: 1 })
		.session(ctx.session)
		.lean<DefenceBest>();
	const before = held?.waves ?? 0;
	const better =
		result.waves > before ||
		(result.waves === before && result.destroyed > (held?.destroyed ?? 0));
	if (result.waves < 1 || !better) {
		return { before, raised: false };
	}
	await FarmDefenceBestModel.updateOne(
		{ day, userId },
		{ $set: { ...result, reachedAt: ctx.now, runId } },
		{ session: ctx.session, upsert: true }
	);
	return { before, raised: true };
}

const NO_GOALS: DefenceFinishResult["goals"] = {
	cappedCents: 0,
	creditsCents: 0,
	reached: 0,
	seeds: [],
};

/**
 * Pays the goals between the day's best before this run and this run: credits
 * up to the weekly limit the arcade games share (ledger reason
 * `farm.defence`) and random seeds into the farm's seed bag.
 */
async function payGoals(
	ctx: FarmCtx,
	run: { _id: ObjectId; userId: ObjectId },
	before: number,
	waves: number
): Promise<DefenceFinishResult["goals"]> {
	const goals = DEFENCE_GOALS.slice(goalsReached(before), goalsReached(waves));
	if (goals.length === 0) {
		return NO_GOALS;
	}
	const owed = goals.reduce((sum, goal) => sum + goal.creditsCents, 0);
	const creditsCents = await claimWeeklyCredits(
		run.userId,
		owed,
		ctx.now,
		ctx.session
	);
	if (creditsCents === null) {
		throw FARM_ERRORS.busy();
	}
	if (creditsCents > 0) {
		await applyDeltas(
			run.userId,
			{ credits: creditsCents },
			{
				meta: { source: ctx.source, waves },
				reason: "farm.defence",
				ref: { id: run._id, type: "FarmDefenceRun" },
				session: ctx.session,
			}
		);
	}
	const seeds = goals.flatMap((goal) =>
		Array.from({ length: goal.seeds }, () => rollSeed(ctx.rng))
	);
	if (seeds.length > 0) {
		const plot = await loadPlot(run.userId, ctx.session, ctx.now);
		const bag: Record<string, number> = {};
		for (const id of seeds) {
			bag[`seeds.${id}`] = (bag[`seeds.${id}`] ?? 0) + 1;
		}
		await savePlot(plot, { $inc: bag }, ctx.session);
	}
	return {
		cappedCents: owed - creditsCents,
		creditsCents,
		reached: goals.length,
		seeds,
	};
}

async function bestOn(
	userId: ObjectId,
	day: number
): Promise<DefenceBest | null> {
	const row = await FarmDefenceBestModel.findOne({ day, userId })
		.select({ destroyed: 1, waves: 1 })
		.lean<DefenceBest>();
	return row ? { destroyed: row.destroyed, waves: row.waves } : null;
}

export async function finishDefence(
	userId: string,
	runId: string,
	input: DefenceFinishInput,
	{ now = new Date(), rng = FAIR_RNG }: DefenceOptions = {}
): Promise<DefenceFinishResult> {
	if (!mongoose.isValidObjectId(runId)) {
		throw runNotFound();
	}
	const run = await FarmDefenceRunModel.findById(runId).lean();
	if (!run) {
		throw runNotFound();
	}
	if (run.userId.toHexString() !== userId) {
		throw runNotYours();
	}
	if (run.status === "rejected") {
		// Asked again after a lost answer: the same refusal, never "counted".
		throw refusal(run.rejectedFor ?? "rejected");
	}
	if (run.status !== "open") {
		throw runFinished();
	}
	const verdict = judge(run, input, now);
	if ("reason" in verdict) {
		const closed = await FarmDefenceRunModel.updateOne(
			{ _id: run._id, status: "open" },
			{
				$set: {
					finishedAt: now,
					rejectedFor: verdict.reason,
					status: "rejected",
				},
			}
		);
		if (closed.modifiedCount === 0) {
			throw runFinished();
		}
		throw refusal(verdict.reason);
	}
	const result = { destroyed: verdict.destroyed, waves: verdict.held };
	// Only a daily run counts on its day's board and pays goals. Every run
	// counts on the all-time board.
	const day = run.mode === "daily" ? (run.day ?? null) : null;
	const { guildId, raidId } = run;
	const paid = await withTransaction(async (session) => {
		const ctx: FarmCtx = { now, rng, session, source: "web" };
		const closed = await FarmDefenceRunModel.updateOne(
			{ _id: run._id, status: "open" },
			{ $set: { ...result, finishedAt: now, status: "done" } },
			{ session }
		);
		if (closed.modifiedCount === 0) {
			throw runFinished();
		}
		const allTime = await raiseBest(ctx, run, ALL_TIME, result);
		const daily = day === null ? null : await raiseBest(ctx, run, day, result);
		return {
			goals: daily
				? await payGoals(ctx, run, daily.before, result.waves)
				: NO_GOALS,
			newBest: allTime.raised || daily?.raised === true,
			play:
				result.waves > 0
					? await grantArcadePlay(
							run.userId,
							{
								action: "wave",
								game: "farm",
								ref: { id: run._id, type: "FarmDefenceRun" },
								units: result.waves,
							},
							{ now, session }
						)
					: null,
			raid:
				guildId && raidId
					? await countRaidRun(
							ctx,
							{ guildId, raidId, userId: run.userId },
							result.waves
						)
					: null,
		};
	});
	const [allTime, daily] = await Promise.all([
		bestOn(run.userId, ALL_TIME),
		day === null ? null : bestOn(run.userId, day),
	]);
	const raidMissed = Boolean(raidId) && paid.raid === null;
	return { ...result, ...paid, allTime, daily, raidMissed };
}
