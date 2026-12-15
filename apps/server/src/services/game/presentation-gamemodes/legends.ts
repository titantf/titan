// Defeat the 7 Legends on the game servers (titan-legends):
// - `legend:<legendId>` counters: a player's damage on an awake legend. The
//   player's own damage is `$inc`ed in the event transaction; the shared pool
//   is not (one document every server hits): a `LegendDelta` row is inserted
//   and folded after commit (services/legends/fold.ts), like the community
//   week. Per-hit and per-minute caps: the plugin and the counter prefix cap.
// - `legend.wave.lost`: the legend heals 2% of its pool (a negative delta).
// - `legend.killed`: the robot's health left at the kill comes off the pool,
//   credited to the killer.
// - `legend:do:<code>` counters: everything else a player does on any server
//   (a Titan Law code: kills, captures, healing, the weak points) hits the
//   legend at the front, at the rate of the shared table
//   (@hype/contracts/legends-damage); a finished contract does too
//   (`dealFrontLegendDamage`, from the contracts handler). The community boss
//   fight of the update page.
// Everything is ignored while the `legendsHunt` flag is off, and for a legend
// that is not awake at the time of the event.
import {
	LEGEND_CLASSES,
	LEGEND_HEAL_SHARE,
	LEGEND_WEAK_POINT_BASE,
	type LegendClass,
	legendDamageFor,
	legendDamageRule,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendDamageModel,
	LegendDeltaModel,
	LegendHuntModel,
	ProfileModel,
} from "@hype/db";

import { isFlagEnabled } from "../../core/flags";
import { legendFoldSoon } from "../../legends/fold";
import { isObjectId } from "../challenges-contracts/caps";
import type {
	CounterEntryInput,
	CounterWindow,
	EventCtx,
} from "../core/registry";
import type { ObjectId } from "../core/types";

interface AwakeBoss {
	_id: ObjectId;
	maxHealth: number;
	robotHealth: number;
}

/** The boss when it is awake at the event's time, else null. */
async function awakeBoss(
	ctx: EventCtx,
	legendId: string | undefined
): Promise<AwakeBoss | null> {
	if (!isObjectId(legendId)) {
		return null;
	}
	const boss = await LegendBossModel.findById(
		legendId,
		{ beatenAt: 1, hunt: 1, maxHealth: 1, robotHealth: 1, wakesAt: 1 },
		{ session: ctx.session }
	).lean<
		AwakeBoss & { beatenAt: Date | null; hunt: ObjectId; wakesAt: Date }
	>();
	if (!boss || boss.beatenAt || boss.wakesAt > ctx.occurredAt) {
		return null;
	}
	const hunt = await LegendHuntModel.findById(
		boss.hunt,
		{ endsAt: 1 },
		{ session: ctx.session }
	).lean<{ endsAt: Date }>();
	return hunt && hunt.endsAt > ctx.occurredAt ? boss : null;
}

/** Add to a player's own damage on a boss (the top 10 and the banner). */
async function addPlayerDamage(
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

/** Queue a pool change and fold it after commit. */
async function addPoolDelta(
	ctx: EventCtx,
	bossId: ObjectId,
	delta: number,
	player: { steamId: string; userId: ObjectId } | null
): Promise<void> {
	await LegendDeltaModel.create(
		[
			{
				bossId,
				delta,
				steamId: player?.steamId ?? null,
				userId: player?.userId ?? null,
			},
		],
		{ session: ctx.session }
	);
	const key = String(bossId);
	ctx.afterCommit(async () => {
		await legendFoldSoon(key);
	});
}

interface FrontBoss {
	_id: ObjectId;
	className: LegendClass | null;
}

/**
 * The legend at the front at the event's time: the awake one with the lowest
 * slot of the latest hunt (`frontLegend` of the page), or null.
 */
async function frontBoss(ctx: EventCtx): Promise<FrontBoss | null> {
	const hunt = await LegendHuntModel.findOne(
		{},
		{ endsAt: 1 },
		{ session: ctx.session }
	)
		.sort({ season: -1 })
		.lean<{ _id: ObjectId; endsAt: Date }>();
	if (!hunt || hunt.endsAt <= ctx.occurredAt) {
		return null;
	}
	const boss = await LegendBossModel.findOne(
		{ beatenAt: null, hunt: hunt._id, wakesAt: { $lte: ctx.occurredAt } },
		{ className: 1 },
		{ session: ctx.session }
	)
		.sort({ slot: 1 })
		.lean<{ _id: ObjectId; className: string | null }>();
	if (!boss) {
		return null;
	}
	const known = LEGEND_CLASSES.find((c) => c === boss.className) ?? null;
	return { _id: boss._id, className: known };
}

/** A Law code the game may report as `legend:do:<code>` (not the robot hit). */
export function isLegendPlayCode(code: string): boolean {
	const rule = legendDamageRule(code);
	if (rule) {
		return rule.origin === "game" && code !== "boss_damage";
	}
	return Object.hasOwn(LEGEND_WEAK_POINT_BASE, code);
}

/** Hit the front legend for the event's player; returns the damage dealt. */
async function hitFront(
	ctx: EventCtx,
	amounts: ReadonlyMap<string, number>
): Promise<number> {
	if (!(ctx.steamId && ctx.userId)) {
		return 0;
	}
	const boss = await frontBoss(ctx);
	if (!boss) {
		return 0;
	}
	let damage = 0;
	for (const [code, amount] of amounts) {
		damage += legendDamageFor(code, amount, boss.className);
	}
	if (damage <= 0) {
		return 0;
	}
	const player = { steamId: ctx.steamId, userId: ctx.userId };
	await addPlayerDamage(ctx, boss._id, player, damage);
	await addPoolDelta(ctx, boss._id, damage, player);
	return damage;
}

/**
 * Damage on the front legend for `amount` of a table code by the event's
 * player (a finished contract is `finish_contract`, 1). 0 while the flag is
 * off or no legend is awake.
 */
export async function dealFrontLegendDamage(
	ctx: EventCtx,
	code: string,
	amount: number
): Promise<number> {
	if (!(await isFlagEnabled("legendsHunt"))) {
		return 0;
	}
	return await hitFront(ctx, new Map([[code, amount]]));
}

/** `legend:<legendId>` and `legend:do:<code>` handler. */
export async function applyLegendCounters(
	ctx: EventCtx,
	entries: CounterEntryInput[],
	_window: CounterWindow
): Promise<{ ignored: string[] }> {
	const all = entries.map((e) => e.key);
	if (!(ctx.steamId && ctx.userId && (await isFlagEnabled("legendsHunt")))) {
		return { ignored: all };
	}
	const player = { steamId: ctx.steamId, userId: ctx.userId };
	const ignored: string[] = [];
	const play = new Map<string, number>();
	for (const entry of entries) {
		if (entry.parts[0] === "do") {
			const code = entry.parts[1] ?? "";
			if (entry.parts.length === 2 && isLegendPlayCode(code)) {
				play.set(code, (play.get(code) ?? 0) + Math.max(0, entry.delta));
			} else {
				ignored.push(entry.key);
			}
			continue;
		}
		const boss =
			entry.parts.length === 1
				? // biome-ignore lint/performance/noAwaitInLoops: one entry per awake legend in practice
					await awakeBoss(ctx, entry.parts[0])
				: null;
		const damage = Math.floor(entry.delta);
		if (!boss) {
			ignored.push(entry.key);
			continue;
		}
		if (damage <= 0) {
			continue;
		}
		await addPlayerDamage(ctx, boss._id, player, damage);
		await addPoolDelta(ctx, boss._id, damage, player);
	}
	if (play.size > 0) {
		await hitFront(ctx, play);
	}
	return { ignored };
}

/** `legend.wave.lost`: the legend heals 2% of its pool. */
export async function applyLegendWaveLost(
	ctx: EventCtx,
	p: { legendId: string }
): Promise<{ healed: number }> {
	if (!(await isFlagEnabled("legendsHunt"))) {
		return { healed: 0 };
	}
	const boss = await awakeBoss(ctx, p.legendId);
	if (!boss) {
		return { healed: 0 };
	}
	const healed = Math.round(boss.maxHealth * LEGEND_HEAL_SHARE);
	await addPoolDelta(ctx, boss._id, -healed, null);
	ctx.audit({ legendId: p.legendId });
	return { healed };
}

/** `legend.killed`: the robot's health left comes off the pool. */
export async function applyLegendKilled(
	ctx: EventCtx,
	p: { killer: string | null; legendId: string; remaining: number }
): Promise<{ credited: number }> {
	if (!(await isFlagEnabled("legendsHunt"))) {
		return { credited: 0 };
	}
	const boss = await awakeBoss(ctx, p.legendId);
	if (!boss) {
		return { credited: 0 };
	}
	const credited = Math.max(0, Math.min(p.remaining, boss.robotHealth));
	if (credited === 0) {
		return { credited };
	}
	const profile = p.killer
		? await ProfileModel.findOne(
				{ steamId: p.killer },
				{ steamId: 1, userId: 1 },
				{ session: ctx.session }
			).lean<{ steamId: string; userId?: ObjectId }>()
		: null;
	const killer =
		profile?.userId && p.killer
			? { steamId: p.killer, userId: profile.userId }
			: null;
	if (killer) {
		await addPlayerDamage(ctx, boss._id, killer, credited);
	}
	await addPoolDelta(ctx, boss._id, credited, killer);
	ctx.audit({ killer: p.killer, legendId: p.legendId });
	return { credited };
}
