// Playing a pending action: the attack on one landmark (after an optional
// switch to a friend or revenge target) and the raid's crate picks. Each
// removes or changes the pending action in one write guarded by its id, so
// a second resolution of the same action finds nothing to play.
import type { FortunePlayer } from "@hype/contracts/fortune";
import { fortuneStars } from "@hype/contracts/fortune-board";
import {
	fortuneLandmarkIndex,
	fortuneMap,
} from "@hype/contracts/fortune-catalog";
import {
	fortuneAttackCoins,
	fortuneOpenCrate,
	fortuneStrike,
} from "@hype/contracts/fortune-combat";
import { FortuneBoardModel, FortuneHitModel } from "@hype/db";
import { openBoard } from "./actions";
import type { Board, ObjectId, StoredPending } from "./board";
import { coreOf, saveBoard } from "./board";
import type { FortuneCtx } from "./context";
import { fortuneError, rule } from "./errors";
import { closeRaid, recordHit } from "./pending";
import { playerCard } from "./players";
import { switchable } from "./targets";

type Pending<K extends StoredPending["kind"]> = StoredPending & { kind: K };

async function pendingOf<K extends StoredPending["kind"]>(
	ctx: FortuneCtx,
	userId: ObjectId,
	kind: K
): Promise<{ board: Board; pending: Pending<K> }> {
	const board = await openBoard(ctx, userId);
	const { pending } = board;
	if (pending?.kind !== kind) {
		throw fortuneError(
			kind === "attack" ? "NO_PENDING_ATTACK" : "NO_PENDING_RAID"
		);
	}
	return { board, pending: pending as Pending<K> };
}

const boardOf = (ctx: FortuneCtx, filter: Record<string, unknown>) =>
	FortuneBoardModel.findOne(filter, {}, { session: ctx.session }).lean<Board>();

export interface Attacked {
	blocked: boolean;
	board: Board;
	coinsWon: number;
	damagedAfter: boolean;
	landmarkId: string;
	shieldsLeft: number | null;
	stageAfter: number;
	target: FortunePlayer;
}

/**
 * The pending attack lands on one landmark of the target's current map. An
 * Uber blocks it (smaller payout). The attacker's open hits from the target
 * count as revenged.
 */
export async function attack(
	ctx: FortuneCtx,
	userId: ObjectId,
	landmarkId: string
): Promise<Attacked> {
	const { board, pending } = await pendingOf(ctx, userId, "attack");
	const target = await boardOf(ctx, { userId: pending.targetId });
	if (!target) {
		throw fortuneError("PLAYER_NOT_FOUND");
	}
	const map = fortuneMap(target.mapIndex);
	const index = fortuneLandmarkIndex(map, landmarkId);
	if (index < 0) {
		throw fortuneError("LANDMARK_NOT_FOUND");
	}
	const struck = rule(() => fortuneStrike(coreOf(target), index));
	const hitTarget = await saveBoard(
		target,
		{
			$inc: { hitsUnread: 1 },
			$set: {
				landmarks: struck.landmarks,
				lastHitAt: ctx.now,
				shields: struck.shields,
				stars: fortuneStars(target.mapIndex, struck.landmarks),
			},
		},
		ctx.session
	);
	await recordHit(ctx, {
		attackerId: userId,
		blocked: struck.blocked,
		coinsLost: 0,
		kind: "attack",
		landmarkId,
		mapId: map.id,
		pendingId: pending.id,
		targetId: target.userId,
	});
	await FortuneHitModel.updateMany(
		{ attackerId: target.userId, revengedAt: null, targetId: userId },
		{ $set: { revengedAt: ctx.now } },
		{ session: ctx.session }
	);
	const coinsWon = fortuneAttackCoins(
		struck.blocked,
		board.mapIndex,
		pending.bet
	);
	const saved = await saveBoard(
		board,
		{ $inc: { coins: coinsWon }, $set: { pending: null } },
		ctx.session,
		{ "pending.id": pending.id }
	);
	return {
		blocked: struck.blocked,
		board: saved,
		coinsWon,
		damagedAfter: struck.damagedAfter,
		landmarkId,
		shieldsLeft: struck.blocked ? struck.shields : null,
		stageAfter: struck.stageAfter,
		target: await playerCard(hitTarget, ctx.session),
	};
}

/**
 * Points the pending attack at a friend or a revenge target instead of the
 * server's pick. The bet and the timer stay: switching never rolls again.
 */
export async function switchTarget(
	ctx: FortuneCtx,
	userId: ObjectId,
	steamId: string
): Promise<Board> {
	const { board, pending } = await pendingOf(ctx, userId, "attack");
	if (board.steamId === steamId) {
		throw fortuneError("CANNOT_TARGET_SELF");
	}
	const target = await boardOf(ctx, { steamId });
	if (!target) {
		throw fortuneError("PLAYER_NOT_FOUND");
	}
	if (target.userId.equals(pending.targetId)) {
		return board;
	}
	const { eligible, known } = await switchable(ctx, board, pending.targetId);
	if (!known.has(String(target.userId))) {
		throw fortuneError("TARGET_NOT_ALLOWED");
	}
	if (!eligible.some((b) => b.userId.equals(target.userId))) {
		throw fortuneError("TARGET_PROTECTED");
	}
	return await saveBoard(
		board,
		{ $set: { "pending.targetId": target.userId } },
		ctx.session,
		{ "pending.id": pending.id }
	);
}

export interface Picked {
	board: Board;
	coins: number;
	done: boolean;
	picksLeft: number;
	revealed: { coins: number; spot: number }[] | null;
	totalCoins: number;
}

/**
 * Opens one crate of the pending raid. Its coins were committed before the
 * first pick; the last pick closes the raid and the rest goes back.
 */
export async function raidPick(
	ctx: FortuneCtx,
	userId: ObjectId,
	spot: number
): Promise<Picked> {
	const { board, pending } = await pendingOf(ctx, userId, "raid");
	const opened = rule(() =>
		fortuneOpenCrate(pending.crates, pending.opened, spot)
	);
	if (opened.done) {
		await closeRaid(ctx, board, { ...pending, opened: opened.opened });
	}
	const saved = await saveBoard(
		board,
		{
			$inc: { coins: opened.coins },
			$set: opened.done
				? { pending: null }
				: { "pending.opened": opened.opened },
		},
		ctx.session,
		{ "pending.id": pending.id }
	);
	return {
		board: saved,
		coins: opened.coins,
		done: opened.done,
		picksLeft: opened.picksLeft,
		revealed: opened.done
			? pending.crates.map((coins, s) => ({ coins, spot: s }))
			: null,
		totalCoins: opened.totalCoins,
	};
}
