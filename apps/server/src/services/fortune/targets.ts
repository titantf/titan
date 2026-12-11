// Who can be attacked or raided. Only real, active players: a board that spun
// within `inactiveMs`, whose first spin is older than `newPlayerMs`, never the
// attacker, never a player the attacker hit within `pairCooldownMs`. The
// server's own pick also rests a player for `targetRestMs` after any hit.
// Friends (follows both ways, as old as the farm's friend rule) and players
// who hit the attacker this week may be picked instead for an attack.
import { FARM_RULES } from "@hype/contracts/farm-catalog";
import { FORTUNE_RULES } from "@hype/contracts/fortune-catalog";
import {
	fortuneRaidPairDailyCap,
	fortuneRaidPot,
	fortuneRaidWeeklyCap,
} from "@hype/contracts/fortune-rules";
import { DAY_MS, utcDay, utcWeek } from "@hype/contracts/utc-day";
import { FortuneBoardModel, FortuneHitModel } from "@hype/db";

import { mutualFriends } from "../social/follows";
import type { Board, ObjectId } from "./board";
import type { FortuneCtx } from "./context";

/** Boards looked at for one pick (the most recently active first). */
const CANDIDATES = 60;

const ago = (now: Date, ms: number) => new Date(now.getTime() - ms);

/** A board that may be hit at all at `now` (protection rules only). */
export const isActivePlayer = (
	board: Pick<Board, "firstSpinAt" | "lastSpinAt">,
	now: Date
): boolean =>
	board.lastSpinAt !== null &&
	board.firstSpinAt !== null &&
	board.lastSpinAt.getTime() >= now.getTime() - FORTUNE_RULES.inactiveMs &&
	board.firstSpinAt.getTime() <= now.getTime() - FORTUNE_RULES.newPlayerMs;

/** Something on the map is built, so an attack has somewhere to land. */
export const hasAttackable = (board: Pick<Board, "landmarks">): boolean =>
	board.landmarks.some((l) => l.stage > 0);

const activeFilter = (now: Date) => ({
	firstSpinAt: { $lte: ago(now, FORTUNE_RULES.newPlayerMs) },
	lastSpinAt: { $gte: ago(now, FORTUNE_RULES.inactiveMs) },
});

/** Players the attacker hit within the pair cooldown. */
export async function cooledTargets(
	ctx: FortuneCtx,
	attackerId: ObjectId
): Promise<ObjectId[]> {
	return await FortuneHitModel.distinct(
		"targetId",
		{
			attackerId,
			createdAt: { $gt: ago(ctx.now, FORTUNE_RULES.pairCooldownMs) },
		},
		{ session: ctx.session }
	);
}

/** Active boards the server may pick, the most recently active first. */
async function candidates(
	ctx: FortuneCtx,
	attackerId: ObjectId,
	extra: Record<string, unknown>
): Promise<Board[]> {
	const cooled = await cooledTargets(ctx, attackerId);
	return await FortuneBoardModel.find(
		{
			...activeFilter(ctx.now),
			...extra,
			$or: [
				{ lastHitAt: null },
				{ lastHitAt: { $lt: ago(ctx.now, FORTUNE_RULES.targetRestMs) } },
			],
			userId: { $nin: [attackerId, ...cooled] },
		},
		{},
		{ session: ctx.session }
	)
		.sort({ lastSpinAt: -1, _id: 1 })
		.limit(CANDIDATES)
		.lean<Board[]>();
}

const pickOne = <T>(ctx: FortuneCtx, list: readonly T[]): T | null =>
	list.length === 0 ? null : (list[ctx.rng.int(0, list.length)] ?? null);

/** The server's attack target: an active player with something built. Null when nobody fits. */
export async function pickAttackTarget(
	ctx: FortuneCtx,
	attacker: Board
): Promise<Board | null> {
	return pickOne(
		ctx,
		await candidates(ctx, attacker.userId, {
			"landmarks.stage": { $gt: 0 },
		})
	);
}

/** Raid coins taken by an attacker: this UTC week, and per target today. */
async function raidTaken(
	ctx: FortuneCtx,
	attackerId: ObjectId
): Promise<{ byTargetToday: Map<string, number>; week: number }> {
	const rows = await FortuneHitModel.find(
		{ attackerId, kind: "raid", week: utcWeek(ctx.now) },
		{ coinsLost: 1, day: 1, targetId: 1 },
		{ session: ctx.session }
	).lean<{ coinsLost: number; day: string; targetId: ObjectId }[]>();
	const today = utcDay(ctx.now);
	const byTargetToday = new Map<string, number>();
	let week = 0;
	for (const row of rows) {
		week += row.coinsLost;
		if (row.day === today) {
			const key = String(row.targetId);
			byTargetToday.set(key, (byTargetToday.get(key) ?? 0) + row.coinsLost);
		}
	}
	return { byTargetToday, week };
}

export interface RaidPick {
	pot: number;
	target: Board;
}

/**
 * The server's raid target and the coins of the raid's pot: a share of what
 * the target holds above their floor, inside the attacker's caps (per
 * target and UTC day, per UTC week). Null when nobody has anything to take.
 */
export async function pickRaidTarget(
	ctx: FortuneCtx,
	attacker: Board,
	bet: number
): Promise<RaidPick | null> {
	const taken = await raidTaken(ctx, attacker.userId);
	const weekLeft = fortuneRaidWeeklyCap(attacker.mapIndex) - taken.week;
	if (weekLeft <= 0) {
		return null;
	}
	const pairCap = fortuneRaidPairDailyCap(attacker.mapIndex);
	const boards = await candidates(ctx, attacker.userId, {
		coins: { $gt: FORTUNE_RULES.raidFloorCoins },
	});
	const pots = boards
		.map((target) => ({
			pot: fortuneRaidPot({
				attackerMapIndex: attacker.mapIndex,
				bet,
				pairLeft:
					pairCap - (taken.byTargetToday.get(String(target.userId)) ?? 0),
				stash: target.coins,
				targetMapIndex: target.mapIndex,
				weekLeft,
			}),
			target,
		}))
		.filter((p) => p.pot > 0);
	return pickOne(ctx, pots);
}

export interface Switchable {
	/** Friends and revenge targets that may be attacked now. */
	eligible: Board[];
	/** Every friend and revenge target, eligible or not (to tell the two errors apart). */
	known: Set<string>;
}

/** Players who hit `userId` within the revenge window and were not answered yet. */
async function revengeIds(
	ctx: FortuneCtx,
	userId: ObjectId
): Promise<ObjectId[]> {
	return await FortuneHitModel.distinct(
		"attackerId",
		{
			createdAt: { $gt: ago(ctx.now, FORTUNE_RULES.revengeDays * DAY_MS) },
			revengedAt: null,
			targetId: userId,
		},
		{ session: ctx.session }
	);
}

/**
 * Players an attack may switch to: friends (follows both ways, at least
 * `friendMinAgeDays` old) and revenge targets, without the current target.
 */
export async function switchable(
	ctx: FortuneCtx,
	attacker: Pick<Board, "userId">,
	currentTargetId: ObjectId | null
): Promise<Switchable> {
	const oldEnough = ctx.now.getTime() - FARM_RULES.friendMinAgeDays * DAY_MS;
	// One query at a time: a transaction's session runs no parallel operations.
	const friends = await mutualFriends(attacker.userId);
	const revenge = await revengeIds(ctx, attacker.userId);
	const cooled = await cooledTargets(ctx, attacker.userId);
	// Revenge targets first, then friends; each player once.
	const ids = new Map<string, ObjectId>();
	for (const id of [
		...revenge,
		...friends
			.filter((f) => f.since.getTime() <= oldEnough)
			.map((f) => f.userId),
	]) {
		if (!(id.equals(attacker.userId) || currentTargetId?.equals(id))) {
			ids.set(String(id), id);
		}
	}
	const known = new Set(ids.keys());
	if (ids.size === 0) {
		return { eligible: [], known };
	}
	const cooledSet = new Set(cooled.map(String));
	const boards = await FortuneBoardModel.find(
		{ userId: { $in: [...ids.values()] } },
		{},
		{ session: ctx.session }
	).lean<Board[]>();
	const order = new Map([...ids.keys()].map((id, i) => [id, i]));
	const eligible = boards
		.filter(
			(b) =>
				isActivePlayer(b, ctx.now) &&
				hasAttackable(b) &&
				!cooledSet.has(String(b.userId))
		)
		.sort(
			(a, b) =>
				(order.get(String(a.userId)) ?? 0) - (order.get(String(b.userId)) ?? 0)
		)
		.slice(0, FORTUNE_RULES.switchTargets);
	return { eligible, known };
}
