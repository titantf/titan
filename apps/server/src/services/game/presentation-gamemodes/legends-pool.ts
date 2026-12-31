// Defeat the 7 Legends: what every legends handler (legends.ts) shares, the
// awake boss of an event, today's order ticks, a player's own damage and the
// pool deltas the fold applies and writes to the ledger (#870).
import {
	LEGEND_CLASSES,
	type LegendClass,
	type LegendFightState,
	legendAwakeFrom,
	legendModifierOf,
	legendOrderCodes,
	legendOrderDay,
	legendPhaseOf,
	rotationTurnAt,
} from "@hype/contracts/legends-hunt";
import type { LegendLedgerKind } from "@hype/contracts/legends-ledger";
import {
	LegendBossModel,
	LegendDamageModel,
	LegendDeltaModel,
	LegendHuntModel,
	LegendOrderTickModel,
} from "@hype/db";

import { foldLegendLater } from "../../legends/fold";
import { huntAt } from "../../legends/roster";
import { isObjectId } from "../challenges-contracts/caps";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";
import { type LegendPlayerDetail, legendSourceOf } from "./legends-source";

/** Boss fields every handler reads. */
const BOSS_FIELDS = {
	beatenAt: 1,
	className: 1,
	hunt: 1,
	maxHealth: 1,
	modifier: 1,
	phase: 1,
	robotHealth: 1,
	slot: 1,
	wakesAt: 1,
} as const;

interface BossRow {
	_id: ObjectId;
	beatenAt: Date | null;
	className: string | null;
	hunt: ObjectId;
	maxHealth: number;
	modifier?: string | null;
	phase?: string;
	robotHealth: number;
	slot: number;
	wakesAt: Date;
}

export interface AwakeBoss {
	_id: ObjectId;
	className: LegendClass | null;
	fight: LegendFightState;
	maxHealth: number;
	/** Order day of the event (whole days since the hunt's launch). */
	orderDay: number;
	robotHealth: number;
}

function awake(boss: BossRow, launchAt: Date, at: Date): AwakeBoss {
	return {
		_id: boss._id,
		className: LEGEND_CLASSES.find((c) => c === boss.className) ?? null,
		fight: {
			modifier: legendModifierOf(boss.modifier),
			phase: legendPhaseOf(boss.phase),
		},
		maxHealth: boss.maxHealth,
		orderDay: legendOrderDay(launchAt, at),
		robotHealth: boss.robotHealth,
	};
}

/** The boss when it is awake at the event's time, else null. */
export async function awakeBoss(
	ctx: EventCtx,
	legendId: string | undefined
): Promise<AwakeBoss | null> {
	if (!isObjectId(legendId)) {
		return null;
	}
	const boss = await LegendBossModel.findById(legendId, BOSS_FIELDS, {
		session: ctx.session,
	}).lean<BossRow>();
	if (
		!boss ||
		boss.beatenAt ||
		legendAwakeFrom(boss.wakesAt) > ctx.occurredAt
	) {
		return null;
	}
	const hunt = await LegendHuntModel.findById(
		boss.hunt,
		{ endsAt: 1, launchAt: 1 },
		{ session: ctx.session }
	).lean<{ endsAt: Date; launchAt: Date }>();
	const at = ctx.occurredAt;
	return hunt && hunt.launchAt <= at && hunt.endsAt > at
		? awake(boss, hunt.launchAt, at)
		: null;
}

/** Tick what today's orders of the boss ask for (folded by the job). */
export async function tickOrders(
	ctx: EventCtx,
	boss: AwakeBoss,
	amounts: ReadonlyMap<string, number>
): Promise<void> {
	const wanted = new Set<string>(
		legendOrderCodes(String(boss._id), boss.orderDay)
	);
	const ticks = [...amounts]
		.filter(([code, amount]) => wanted.has(code) && amount > 0)
		.map(([code, amount]) => ({
			amount: Math.floor(amount),
			bossId: boss._id,
			code,
			day: boss.orderDay,
		}));
	if (ticks.length > 0) {
		await LegendOrderTickModel.insertMany(ticks, { session: ctx.session });
	}
}

/** Add to a player's own damage on a boss (the top 10 and the banner). */
export async function addPlayerDamage(
	ctx: EventCtx,
	bossId: ObjectId,
	player: { steamId: string; userId: ObjectId },
	damage: number
): Promise<void> {
	await LegendDamageModel.updateOne(
		{ bossId, userId: player.userId },
		{ $inc: { damage }, $set: { steamId: player.steamId } },
		{ session: ctx.session, upsert: true }
	);
}

/** One pool change: its amount and what the ledger says about it. */
export interface PoolPart {
	code: string | null;
	delta: number;
	kind: LegendLedgerKind;
	/** Raw amount behind it (kills, healing points, robot damage). */
	units: number;
}

/** Queue pool changes and fold them after commit. */
export async function addPoolDelta(
	ctx: EventCtx,
	bossId: ObjectId,
	player: { steamId: string; userId: ObjectId } | null,
	parts: readonly PoolPart[],
	detail?: LegendPlayerDetail
): Promise<void> {
	const src = await legendSourceOf(ctx, detail);
	await LegendDeltaModel.create(
		parts.map((part) => ({
			...part,
			at: ctx.occurredAt,
			bossId,
			src,
			steamId: player?.steamId ?? null,
			userId: player?.userId ?? null,
		})),
		{ ordered: true, session: ctx.session }
	);
	const key = String(bossId);
	ctx.afterCommit(() => foldLegendLater(key));
}

/**
 * The target at the event's time: the legend of the rotation's turn (#871,
 * `targetLegend` of the page) while it is awake, or null.
 */
export async function frontBoss(ctx: EventCtx): Promise<AwakeBoss | null> {
	const hunt = await huntAt(ctx.occurredAt, ctx.session);
	if (!hunt || hunt.endsAt <= ctx.occurredAt) {
		return null;
	}
	const bosses = await LegendBossModel.find({ hunt: hunt._id }, BOSS_FIELDS, {
		session: ctx.session,
	}).lean<BossRow[]>();
	const { slot } = rotationTurnAt(ctx.occurredAt, bosses);
	const boss = bosses.find((b) => b.slot === slot && !b.beatenAt);
	return boss && legendAwakeFrom(boss.wakesAt) <= ctx.occurredAt
		? awake(boss, hunt.launchAt, ctx.occurredAt)
		: null;
}
