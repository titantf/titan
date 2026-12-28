// Heals of Defeat the 7 Legends (#1002, after Renown's community boss; the
// numbers and the math are pure in @hype/contracts/legends-heal). A heal is
// a negative `LegendDelta` (folded like any hit, so the ledger has it) and
// a `LegendHeal` row with a unique key, written in one transaction: the same
// heal never lands twice. The row is what the site draws as a green tick-up
// and what the game plugin prints once in chat; the feeds get one line per
// heal. Regen and escort ticks come at most once an hour (./heal-tick.ts).
//
// Here: writing a heal, the missed order heal, sabotage orders and the reads.
import {
	LEGEND_HEAL_EVENTS_MAX,
	LEGEND_HEAL_SOURCES,
	LEGEND_ORDER_INFO,
	type LegendEscort,
	type LegendHealEvent,
	type LegendHealSource,
	type LegendOrder,
	type LegendOrderCode,
	type LegendSabotage,
	legendCapHeal,
	legendHealConfig,
	legendHealText,
	legendOrderCodes,
	legendOrderEndText,
	legendSabotageDay,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendDeltaModel,
	LegendHealModel,
	type mongoose,
} from "@hype/db";
import type { LegendsGameResponse } from "@hype/game-contract";

import { logGameError } from "../game/core/log";
import { requestLegendFold } from "./fold";
import { legendTitle, postLegendFeeds, postLegendNews } from "./news";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;
type GameHeal = NonNullable<LegendsGameResponse["heals"]>[number];
type GameEscort = LegendsGameResponse["legends"][number]["escort"];

export interface HealBoss {
	_id: Id;
	name: string;
	slot: number;
}

export interface HealInput {
	amount: number;
	/** Unique per thing that healed. */
	key: string;
	label: string;
	source: LegendHealSource;
}

export interface HealRow {
	amount: number;
	at: Date;
	bossId: Id;
	key: string;
	label: string;
	slot: number;
	source: string;
	text: string;
}

/**
 * Write one heal in `session`: capped so the bar never goes above full,
 * nothing on a beaten legend, nothing twice for one key. Null when nothing
 * healed.
 */
export async function writeLegendHeal(
	boss: HealBoss,
	input: HealInput,
	now: Date,
	session: Session
): Promise<HealRow | null> {
	if (input.amount <= 0) {
		return null;
	}
	// One operation at a time: a transaction's session runs no parallel ones.
	const seen = await LegendHealModel.exists({ key: input.key }).session(
		session
	);
	const fresh = await LegendBossModel.findById(boss._id, {
		beatenAt: 1,
		damage: 1,
		maxHealth: 1,
	})
		.session(session)
		.lean<{ beatenAt: Date | null; damage: number; maxHealth: number }>();
	if (!fresh || seen) {
		return null;
	}
	const pending = await LegendDeltaModel.aggregate<{ delta: number }>([
		{ $match: { bossId: boss._id } },
		{ $group: { _id: null, delta: { $sum: "$delta" } } },
	]).session(session);
	const amount = legendCapHeal(
		input.amount,
		fresh.damage + (pending[0]?.delta ?? 0),
		fresh.maxHealth,
		Boolean(fresh.beatenAt)
	);
	if (amount <= 0) {
		return null;
	}
	const row: HealRow = {
		amount,
		at: now,
		bossId: boss._id,
		key: input.key,
		label: input.label,
		slot: boss.slot,
		source: input.source,
		text: legendHealText(legendTitle(boss), amount, input.label),
	};
	await LegendHealModel.create([row], { session });
	await LegendDeltaModel.create(
		[
			{
				// The ledger's kind and code (#870): a heal, by its source.
				at: now,
				bossId: boss._id,
				code: input.source,
				delta: -amount,
				kind: "heal",
				steamId: null,
				units: 1,
				userId: null,
			},
		],
		{ session }
	);
	return row;
}

async function afterLegendHeal(row: HealRow): Promise<void> {
	try {
		await requestLegendFold(String(row.bossId));
		await postLegendFeeds(
			{
				key: `heal:${row.key}`,
				site: true,
				text: row.text,
				title: row.text,
			},
			row.at
		);
	} catch (error) {
		logGameError("[legends] heal after commit failed", error);
	}
}

/** After commit: fold the heals into the bar and post their feed lines. */
export async function afterLegendHeals(
	rows: readonly (HealRow | null)[]
): Promise<number> {
	let healed = 0;
	for (const row of rows) {
		if (row) {
			healed += row.amount;
			// biome-ignore lint/performance/noAwaitInLoops: a few heals a run, in order
			await afterLegendHeal(row);
		}
	}
	return healed;
}

/* --------------------------------- orders --------------------------------- */

/** The heal of a missed order (`healOnMiss` of the legend's config). */
export function missedOrderHeal(
	boss: HealBoss & { maxHealth: number },
	order: { _id: Id; code: LegendOrderCode }
): HealInput {
	const config = legendHealConfig(boss.slot);
	return {
		amount: Math.round(boss.maxHealth * config.healOnMiss),
		key: `${String(order._id)}:missed`,
		label: `missed order (${LEGEND_ORDER_INFO[order.code].label})`,
		source: "missed_order",
	};
}

/** The day's sabotage order of a legend, or null on a day without one. */
export function legendSabotageCode(
	bossId: Id | string,
	slot: number,
	day: number
): LegendOrderCode | null {
	const key = String(bossId);
	if (!legendSabotageDay(legendHealConfig(slot), key, day)) {
		return null;
	}
	return legendOrderCodes(key, day)[1] ?? null;
}

/** The bulletin when a day with a sabotage order opens (once a day). */
export async function announceSabotage(
	boss: HealBoss,
	{ day, endsAt }: { day: number; endsAt: Date },
	now: Date
): Promise<void> {
	const code = legendSabotageCode(boss._id, boss.slot, day);
	if (!code) {
		return;
	}
	const { regen } = legendHealConfig(boss.slot);
	await postLegendNews(
		{
			key: `${String(boss._id)}:${day}:sabotage`,
			site: true,
			text: `Sabotage! Fill "${LEGEND_ORDER_INFO[code].label}" before ${legendOrderEndText(endsAt)}, or the ${regen.label} of ${legendTitle(boss)} works twice as fast until an order is filled.`,
			title: `Sabotage against ${legendTitle(boss)}`,
		},
		now
	);
}

/**
 * After an order settled: a missed sabotage order speeds regen up; a filled
 * order after that slows it down again.
 */
export async function sabotageAfterOrder(
	boss: HealBoss,
	order: { code: string; day: number },
	status: "closed" | "filled" | "missed",
	now: Date
): Promise<void> {
	const title = legendTitle(boss);
	if (status === "filled") {
		const res = await LegendBossModel.updateOne(
			{ _id: boss._id, sabotagedAt: { $ne: null, $lt: now } },
			{ $set: { sabotagedAt: null } }
		);
		if (res.modifiedCount === 1) {
			await postLegendNews(
				{
					key: `${String(boss._id)}:${order.day}:${order.code}:unsabotaged`,
					site: true,
					text: `Sabotage stopped: the regen of ${title} is back to normal.`,
					title: `Sabotage stopped on ${title}`,
				},
				now
			);
		}
		return;
	}
	const code = legendSabotageCode(boss._id, boss.slot, order.day);
	if (status !== "missed" || code !== order.code) {
		return;
	}
	const res = await LegendBossModel.updateOne(
		{ _id: boss._id, sabotagedAt: null },
		{ $set: { sabotagedAt: now } }
	);
	if (res.modifiedCount === 1) {
		await postLegendNews(
			{
				key: `${String(boss._id)}:${order.day}:sabotaged`,
				site: true,
				text: `The sabotage worked: ${title} regenerates twice as fast until an order is filled.`,
				title: `${title} was sabotaged`,
			},
			now
		);
	}
}

/* ---------------------------------- reads --------------------------------- */

function sourceOf(value: string): LegendHealSource {
	return LEGEND_HEAL_SOURCES.find((s) => s === value) ?? "regen";
}

export function legendHealEvent(row: HealRow): LegendHealEvent {
	return {
		amount: Math.round(row.amount),
		at: row.at.toISOString(),
		id: row.key,
		label: row.label,
		legend: row.slot,
		source: sourceOf(row.source),
		text: row.text,
	};
}

/** Recent heals of some legends, newest first, at most 20 each. */
export async function legendHealsOf(
	bossIds: readonly Id[]
): Promise<Map<string, LegendHealEvent[]>> {
	const lists = await Promise.all(
		bossIds.map((bossId) =>
			LegendHealModel.find({ bossId })
				.sort({ at: -1, _id: -1 })
				.limit(LEGEND_HEAL_EVENTS_MAX)
				.lean<HealRow[]>()
		)
	);
	return new Map(
		bossIds.map((id, i) => [String(id), (lists[i] ?? []).map(legendHealEvent)])
	);
}

/** Heals the game plugin gets: the last 30 minutes, oldest first, at most 20. */
export async function gameLegendHeals(now: Date): Promise<GameHeal[]> {
	const rows = await LegendHealModel.find({
		at: { $gte: new Date(now.getTime() - 30 * 60_000) },
	})
		.sort({ at: -1, _id: -1 })
		.limit(LEGEND_HEAL_EVENTS_MAX)
		.lean<HealRow[]>();
	return rows.reverse().map((row) => ({
		amount: Math.round(row.amount),
		at: Math.floor(row.at.getTime() / 1000),
		id: row.key,
		legend: row.slot,
		text: row.text,
	}));
}

/** The healer escort while it lives, else null. */
export function legendEscortOf(boss: {
	escortHp?: number | null;
	escortMaxHp?: number | null;
	maxHealth: number;
	slot: number;
}): LegendEscort | null {
	const { escort } = legendHealConfig(boss.slot);
	const hp = boss.escortHp ?? 0;
	const maxHp = boss.escortMaxHp ?? 0;
	if (!escort || hp <= 0 || maxHp <= 0) {
		return null;
	}
	return {
		healPerHour: Math.round(boss.maxHealth * escort.healPerHour),
		hp: Math.round(hp),
		maxHp: Math.round(maxHp),
		name: escort.name,
	};
}

/** The escort for the game plugin's poll: name and health while it lives, else null. */
export function gameEscortOf(
	boss: Parameters<typeof legendEscortOf>[0]
): GameEscort {
	const escort = legendEscortOf(boss);
	return escort
		? { hp: escort.hp, maxHp: escort.maxHp, name: escort.name }
		: null;
}

/**
 * The sabotage in force (regen sped up), else today's sabotage order while
 * it is open, else null. `orders`: only the ones that sabotage when missed.
 */
export function legendSabotageOf(
	boss: { _id: Id; sabotagedAt?: Date | null; slot: number },
	orders: readonly LegendOrder[],
	day: number,
	dayEnd: Date
): LegendSabotage | null {
	const { regen, sabotage } = legendHealConfig(boss.slot);
	if (boss.sabotagedAt) {
		return {
			endsAt: dayEnd.toISOString(),
			label: `${sabotage.label}: the ${regen.label} works twice as fast until an order is filled`,
		};
	}
	const code = legendSabotageCode(boss._id, boss.slot, day);
	const order = orders.find((o) => o.code === code && o.status === "open");
	return order
		? { endsAt: order.endsAt, label: `${sabotage.label}: ${order.label}` }
		: null;
}
