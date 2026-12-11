// Fort Fortune: each call in its own transaction (the idempotency layer marks
// its record committed inside it), answered with the new state. Tests pass
// their own clock and RNG through `FortuneOptions`.
import type {
	FortuneAttackResult,
	FortuneAttackTargetResult,
	FortuneBuildResult,
	FortuneCheckInResult,
	FortuneHitsReadResult,
	FortuneRaidPickResult,
	FortuneSpinResult,
	FortuneState,
} from "@hype/contracts/fortune";
import { withTransaction } from "@hype/db/lib/tx";

import { checkIn, place, readHits, spin } from "./actions";
import type { Session } from "./board";
import { peekBoard, toObjectId } from "./board";
import { attack, raidPick, switchTarget } from "./combat";
import type { FortuneCtx, FortuneOptions } from "./context";
import { FAIR_RNG } from "./context";
import { fortuneError } from "./errors";
import { expirePending } from "./pending";
import { fortuneState } from "./state";

function tx<T>(
	options: FortuneOptions,
	fn: (ctx: FortuneCtx) => Promise<T>
): Promise<T> {
	return withTransaction((session: Session) =>
		fn({
			now: options.now ?? new Date(),
			rng: options.rng ?? FAIR_RNG,
			session,
		})
	);
}

/**
 * The player's game. Nothing is created for a player who never played (they
 * see a fresh board); a pending action past its time is played out first.
 */
export const getFortune = (
	userId: string,
	options: FortuneOptions = {}
): Promise<FortuneState> =>
	tx(options, async (ctx) => {
		const board = await peekBoard(toObjectId(userId), ctx.now, ctx.session);
		if (!board) {
			throw fortuneError("PROFILE_NOT_FOUND");
		}
		const current = board.pending ? await expirePending(ctx, board) : board;
		return await fortuneState(ctx, current);
	});

export const spinFortune = (
	userId: string,
	bet: number,
	options: FortuneOptions = {}
): Promise<FortuneSpinResult> =>
	tx(options, async (ctx) => {
		const spun = await spin(ctx, toObjectId(userId), bet);
		return {
			bet,
			coins: spun.coins,
			outcome: spun.outcome,
			paylines: spun.paylines,
			reels: spun.reels,
			spinId: spun.spinId,
			state: await fortuneState(ctx, spun.board),
		};
	});

export const checkInFortune = (
	userId: string,
	options: FortuneOptions = {}
): Promise<FortuneCheckInResult> =>
	tx(options, async (ctx) => {
		const { board, spins } = await checkIn(ctx, toObjectId(userId));
		return { spins, state: await fortuneState(ctx, board) };
	});

export const buildFortune = (
	userId: string,
	landmarkId: string,
	options: FortuneOptions = {}
): Promise<FortuneBuildResult> =>
	tx(options, async (ctx) => {
		const { board, result } = await place(
			ctx,
			toObjectId(userId),
			"build",
			landmarkId
		);
		return { ...result, state: await fortuneState(ctx, board) };
	});

export const repairFortune = (
	userId: string,
	landmarkId: string,
	options: FortuneOptions = {}
): Promise<FortuneBuildResult> =>
	tx(options, async (ctx) => {
		const { board, result } = await place(
			ctx,
			toObjectId(userId),
			"repair",
			landmarkId
		);
		return { ...result, state: await fortuneState(ctx, board) };
	});

export const attackFortune = (
	userId: string,
	landmarkId: string,
	options: FortuneOptions = {}
): Promise<FortuneAttackResult> =>
	tx(options, async (ctx) => {
		const { board, ...result } = await attack(
			ctx,
			toObjectId(userId),
			landmarkId
		);
		return { ...result, state: await fortuneState(ctx, board) };
	});

export const switchFortuneTarget = (
	userId: string,
	steamId: string,
	options: FortuneOptions = {}
): Promise<FortuneAttackTargetResult> =>
	tx(options, async (ctx) => {
		const board = await switchTarget(ctx, toObjectId(userId), steamId);
		const state = await fortuneState(ctx, board);
		if (state.pending?.kind !== "attack") {
			throw fortuneError("NO_PENDING_ATTACK");
		}
		return { pending: state.pending, state };
	});

export const pickFortuneCrate = (
	userId: string,
	spot: number,
	options: FortuneOptions = {}
): Promise<FortuneRaidPickResult> =>
	tx(options, async (ctx) => {
		const { board, ...result } = await raidPick(ctx, toObjectId(userId), spot);
		return { ...result, spot, state: await fortuneState(ctx, board) };
	});

export const readFortuneHits = (
	userId: string,
	options: FortuneOptions = {}
): Promise<FortuneHitsReadResult> =>
	tx(options, async (ctx) => ({
		state: await fortuneState(ctx, await readHits(ctx, toObjectId(userId))),
	}));
