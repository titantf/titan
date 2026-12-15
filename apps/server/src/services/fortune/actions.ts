// The player's own moves: spin, daily check-in, build, repair, reading the
// hits log. Each runs inside the caller's transaction on a board whose
// pending action was already played out if its time ran out (`openBoard`).
// The pure rules decide; this file only loads, picks targets and saves.
import { randomUUID } from "node:crypto";

import type {
	FortuneBuildResult,
	FortuneOutcome,
} from "@hype/contracts/fortune";
import {
	type FortuneBuilt,
	fortuneBuild,
	fortuneCheckIn,
	fortuneRepair,
	fortuneReward,
	fortuneSettleLine,
	fortuneSpendBet,
} from "@hype/contracts/fortune-board";
import {
	type FortuneReels,
	fortuneLandmarkIndex,
	fortuneMap,
} from "@hype/contracts/fortune-catalog";
import {
	fortuneLine,
	fortunePaylines,
	fortuneRollReels,
} from "@hype/contracts/fortune-rules";
import { applyDeltas } from "@hype/db/lib/wallet";

import { grantProfileXp } from "../core/grant-xp";
import { claimWeeklyCredits } from "../farm/weekly-pay";
import {
	type Board,
	coreOf,
	loadBoard,
	type ObjectId,
	type StoredPending,
	saveBoard,
	saveCore,
} from "./board";
import type { FortuneCtx } from "./context";
import { fortuneError, rule } from "./errors";
import { expirePending, newAttack, newRaid } from "./pending";
import { pickAttackTarget, pickRaidTarget } from "./targets";

/** The player's board (created on first use), with a pending action past its time played out. */
export async function openBoard(
	ctx: FortuneCtx,
	userId: ObjectId
): Promise<Board> {
	return await expirePending(
		ctx,
		await loadBoard(userId, ctx.session, ctx.now)
	);
}

export interface Spun {
	board: Board;
	coins: number;
	outcome: FortuneOutcome;
	paylines: number[];
	reels: FortuneReels;
	spinId: string;
}

/**
 * The pending action three rockets or knives start, or null when nobody can
 * be hit (the line then pays coins). A raid takes its pot out of the
 * target's stash here.
 */
async function startPending(
	ctx: FortuneCtx,
	board: Board,
	kind: string,
	bet: number
): Promise<StoredPending | null> {
	if (kind === "attack") {
		const target = await pickAttackTarget(ctx, board);
		return target ? newAttack(ctx, bet, target) : null;
	}
	if (kind === "raid") {
		const pick = await pickRaidTarget(ctx, board, bet);
		return pick ? await newRaid(ctx, bet, pick.target, pick.pot) : null;
	}
	return null;
}

/**
 * One pull: the bet leaves the tank, the server rolls three reels and the
 * line pays. Throws PENDING_ACTION while an attack or raid waits, NO_SPINS.
 */
export async function spin(
	ctx: FortuneCtx,
	userId: ObjectId,
	bet: number
): Promise<Spun> {
	const board = await openBoard(ctx, userId);
	if (board.pending) {
		throw fortuneError("PENDING_ACTION");
	}
	const now = ctx.now.getTime();
	const spent = rule(() => fortuneSpendBet(coreOf(board), bet, now));
	const reels = fortuneRollReels((stops) => ctx.rng.int(0, stops));
	const line = fortuneLine(reels);
	const pending = await startPending(ctx, board, line.kind, bet);
	const settled = fortuneSettleLine(spent, line, bet, now, pending !== null);
	const saved = await saveCore(board, settled.core, ctx.session, {
		$set: {
			firstSpinAt: board.firstSpinAt ?? ctx.now,
			lastSpinAt: ctx.now,
			pending,
		},
	});
	return {
		board: saved,
		coins: settled.coins,
		outcome: settled.outcome,
		paylines: fortunePaylines(reels, line),
		reels,
		spinId: randomUUID(),
	};
}

/** The daily bonus spins. Throws ALREADY_CHECKED_IN on the same UTC day. */
export async function checkIn(
	ctx: FortuneCtx,
	userId: ObjectId
): Promise<{ board: Board; spins: number }> {
	const board = await openBoard(ctx, userId);
	const result = rule(() => fortuneCheckIn(coreOf(board), ctx.now.getTime()));
	return {
		board: await saveCore(board, result.core, ctx.session),
		spins: result.spins,
	};
}

export type BuildKind = "build" | "repair";

export interface Placed {
	board: Board;
	result: Omit<FortuneBuildResult, "state">;
}

/**
 * Pays the reward of the board's map, just finished for the first time: its
 * XP, and its credits as far as the weekly cap shared with Titan Farm allows
 * (ledger reason `fortune.map_reward`). Returns the credits paid. Throws
 * FORTUNE_BUSY when another payout moved the weekly counter at that moment.
 */
async function payMapReward(
	ctx: FortuneCtx,
	board: Board,
	built: FortuneBuilt
): Promise<number> {
	const line = {
		meta: { mapId: fortuneMap(board.mapIndex).id },
		reason: "fortune.map_reward",
		ref: { id: board._id, type: "FortuneBoard" },
	};
	if (!(await grantProfileXp(board.userId, built.xp, line, ctx.session))) {
		throw fortuneError("PROFILE_NOT_FOUND");
	}
	const paid = await claimWeeklyCredits(
		board.userId,
		built.creditsCents,
		ctx.now,
		ctx.session
	);
	if (paid === null) {
		throw fortuneError("FORTUNE_BUSY");
	}
	if (paid > 0) {
		await applyDeltas(
			board.userId,
			{ credits: paid },
			{
				meta: { mapId: fortuneMap(board.mapIndex).id },
				reason: "fortune.map_reward",
				ref: { id: board._id, type: "FortuneBoard" },
				session: ctx.session,
			}
		);
	}
	return paid;
}

/**
 * Builds the next stage of a landmark of the current map, or repairs it.
 * The call that finishes a map for the first time pays its reward.
 */
export async function place(
	ctx: FortuneCtx,
	userId: ObjectId,
	kind: BuildKind,
	landmarkId: string
): Promise<Placed> {
	const board = await openBoard(ctx, userId);
	const core = coreOf(board);
	const index = fortuneLandmarkIndex(fortuneMap(core.mapIndex), landmarkId);
	if (index < 0) {
		throw fortuneError("LANDMARK_NOT_FOUND");
	}
	const built: FortuneBuilt = rule(() =>
		kind === "build" ? fortuneBuild(core, index) : fortuneRepair(core, index)
	);
	const saved = await saveCore(board, built.core, ctx.session);
	const paid = built.firstFinish ? await payMapReward(ctx, board, built) : 0;
	const mapComplete = built.finishedMapIndex !== null;
	const moved = mapComplete && built.core.mapIndex !== core.mapIndex;
	return {
		board: saved,
		result: {
			landmarkId,
			mapComplete,
			nextMapId: moved ? fortuneMap(built.core.mapIndex).id : null,
			reward: fortuneReward(built, paid),
			spentCoins: built.spentCoins,
			stage: built.stage,
			stageBefore: built.stageBefore,
		},
	};
}

/** Marks the hits log read. */
export async function readHits(
	ctx: FortuneCtx,
	userId: ObjectId
): Promise<Board> {
	const board = await openBoard(ctx, userId);
	if (board.hitsUnread === 0) {
		return board;
	}
	return await saveBoard(board, { $set: { hitsUnread: 0 } }, ctx.session);
}
