// The pending attack or raid of a board: how it starts after a spin, how it
// shows, and how it ends. It ends once: the attacker's board loses it in one
// conditional write (version and the action's id) and the FortuneHit row is
// unique on that id. A raid takes its pot out of the target's stash when it
// starts and gives back what was not opened when it closes, so two raids can
// never take the same coins and nobody is drained below their floor.
import type { FortunePending } from "@hype/contracts/fortune";
import { fortuneTargetMap } from "@hype/contracts/fortune-board";
import { FORTUNE_RULES, fortuneMap } from "@hype/contracts/fortune-catalog";
import { fortuneAttackCoins } from "@hype/contracts/fortune-combat";
import {
	fortuneRaidable,
	fortuneRaidCrates,
	fortuneRaidFloor,
} from "@hype/contracts/fortune-rules";
import { utcDay, utcWeek } from "@hype/contracts/utc-day";
import { FortuneBoardModel, FortuneHitModel, mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

import {
	type Board,
	coreOf,
	type ObjectId,
	type StoredPending,
	saveBoard,
} from "./board";
import { type FortuneCtx, shuffleWith } from "./context";
import { fortuneError } from "./errors";
import { cardFor, playerCard, playerCards } from "./players";
import { hasAttackable, switchable } from "./targets";

/** A new pending attack on a target. */
export const newAttack = (
	ctx: FortuneCtx,
	bet: number,
	target: Board
): StoredPending => ({
	bet,
	crates: [],
	expiresAt: new Date(ctx.now.getTime() + FORTUNE_RULES.pendingMs),
	id: new mongoose.Types.ObjectId(),
	kind: "attack",
	opened: [],
	startedAt: ctx.now,
	stash: 0,
	targetId: target.userId,
});

/**
 * A new pending raid: takes the pot out of the target's stash now (never
 * below their floor) and commits the crates, shuffled, before the first pick.
 */
export async function newRaid(
	ctx: FortuneCtx,
	bet: number,
	target: Board,
	pot: number
): Promise<StoredPending> {
	const floor = fortuneRaidFloor(target.mapIndex);
	const taken = await FortuneBoardModel.updateOne(
		{ _id: target._id, coins: { $gte: floor + pot } },
		{ $inc: { coins: -pot, v: 1 } },
		{ session: ctx.session }
	);
	if (taken.modifiedCount !== 1) {
		throw fortuneError("FORTUNE_BUSY");
	}
	return {
		bet,
		crates: shuffleWith(ctx.rng, fortuneRaidCrates(pot)),
		expiresAt: new Date(ctx.now.getTime() + FORTUNE_RULES.pendingMs),
		id: new mongoose.Types.ObjectId(),
		kind: "raid",
		opened: [],
		startedAt: ctx.now,
		stash: fortuneRaidable(target.coins, target.mapIndex),
		targetId: target.userId,
	};
}

/** Inserts the hit row of an action; a second resolution of the same action is FORTUNE_BUSY. */
export async function recordHit(
	ctx: FortuneCtx,
	row: {
		attackerId: ObjectId;
		blocked: boolean;
		coinsLost: number;
		kind: "attack" | "raid";
		landmarkId: string | null;
		mapId: string;
		pendingId: ObjectId;
		targetId: ObjectId;
	}
): Promise<void> {
	try {
		await FortuneHitModel.create(
			[
				{
					...row,
					createdAt: ctx.now,
					day: utcDay(ctx.now),
					week: utcWeek(ctx.now),
				},
			],
			{ session: ctx.session }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			throw fortuneError("FORTUNE_BUSY");
		}
		throw error;
	}
}

/** Marks a target hit: one more unread hit, rested from the server's picks. */
export const markHit = (ctx: FortuneCtx, targetId: ObjectId, coins = 0) =>
	FortuneBoardModel.updateOne(
		{ userId: targetId },
		{
			$inc: { coins, hitsUnread: 1, v: 1 },
			$set: { lastHitAt: ctx.now },
		},
		{ session: ctx.session }
	);

/** Coins of a raid's crates opened so far. */
export const raidTaken = (pending: StoredPending): number =>
	pending.opened.reduce((sum, spot) => sum + (pending.crates[spot] ?? 0), 0);

/**
 * Closes a raid: the crates not opened go back to the target, the hit is
 * logged with what was taken. The caller removes the pending action from
 * the attacker's board in the same transaction.
 */
export async function closeRaid(
	ctx: FortuneCtx,
	attacker: Pick<Board, "userId">,
	pending: StoredPending
): Promise<void> {
	const pot = pending.crates.reduce((sum, coins) => sum + coins, 0);
	const taken = raidTaken(pending);
	const target = await FortuneBoardModel.findOne(
		{ userId: pending.targetId },
		{ mapIndex: 1 },
		{ session: ctx.session }
	).lean<Pick<Board, "mapIndex">>();
	await recordHit(ctx, {
		attackerId: attacker.userId,
		blocked: false,
		coinsLost: taken,
		kind: "raid",
		landmarkId: null,
		mapId: fortuneMap(target?.mapIndex ?? 0).id,
		pendingId: pending.id,
		targetId: pending.targetId,
	});
	await markHit(ctx, pending.targetId, pot - taken);
}

/**
 * True for an action that can hit nobody any more. Either kind: the target's
 * account was deleted since the spin, so there is nothing to show (#6158). An
 * attack: the target's map came to stand empty (they finished it and moved on,
 * or lost their last stage) and there is nobody to switch to. Waiting would
 * only keep the attacker from spinning.
 */
async function nothingToHit(
	ctx: FortuneCtx,
	board: Board,
	pending: StoredPending
): Promise<boolean> {
	const target = await FortuneBoardModel.findOne(
		{ userId: pending.targetId },
		{},
		{ session: ctx.session }
	).lean<Board>();
	if (!target) {
		return true;
	}
	if (pending.kind !== "attack" || hasAttackable(coreOf(target))) {
		return false;
	}
	const { eligible } = await switchable(ctx, board, pending.targetId);
	return eligible.length === 0;
}

/**
 * Plays a pending action whose time ran out, or one with nothing left to hit,
 * the safe way: an attack lands nowhere and pays the smaller
 * (blocked) amount; a raid closes with the crates opened so far. Returns the
 * board after, or the same board when nothing was due.
 */
export async function expirePending(
	ctx: FortuneCtx,
	board: Board
): Promise<Board> {
	const { pending } = board;
	if (!pending) {
		return board;
	}
	const late = pending.expiresAt.getTime() <= ctx.now.getTime();
	if (!(late || (await nothingToHit(ctx, board, pending)))) {
		return board;
	}
	const guard = { "pending.id": pending.id };
	if (pending.kind === "raid") {
		await closeRaid(ctx, board, pending);
		return await saveBoard(
			board,
			{ $set: { pending: null } },
			ctx.session,
			guard
		);
	}
	const coins = fortuneAttackCoins(true, coreOf(board).mapIndex, pending.bet);
	return await saveBoard(
		board,
		{ $inc: { coins }, $set: { pending: null } },
		ctx.session,
		guard
	);
}

/** The pending action as the player sees it. */
export async function pendingView(
	ctx: FortuneCtx,
	board: Board
): Promise<FortunePending | null> {
	const { pending } = board;
	if (!pending) {
		return null;
	}
	const target = await FortuneBoardModel.findOne(
		{ userId: pending.targetId },
		{},
		{ session: ctx.session }
	).lean<Board>();
	if (!target) {
		return null;
	}
	const expiresInSeconds = Math.max(
		0,
		Math.ceil((pending.expiresAt.getTime() - ctx.now.getTime()) / 1000)
	);
	if (pending.kind === "raid") {
		return {
			bet: pending.bet,
			expiresInSeconds,
			kind: "raid",
			mapId: fortuneMap(target.mapIndex).id,
			opened: pending.opened.map((spot) => ({
				coins: pending.crates[spot] ?? 0,
				spot,
			})),
			picks: FORTUNE_RULES.raidPicks,
			spots: pending.crates.length,
			stashCoins: pending.stash,
			target: await playerCard(target, ctx.session),
		};
	}
	const { eligible } = await switchable(ctx, board, target.userId);
	const cards = await playerCards([target, ...eligible], ctx.session);
	const card = (b: Board) => cardFor(cards, b);
	const core = coreOf(target);
	return {
		bet: pending.bet,
		canSwitch: eligible.map(card),
		expiresInSeconds,
		kind: "attack",
		map: fortuneTargetMap(core.mapIndex, core.landmarks),
		target: card(target),
	};
}
