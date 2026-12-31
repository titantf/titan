// The heal step of the `legends-fold` job (#1002, every 10 min): regen and
// the healer escort's heal over the time a legend was the rotation's target
// (#871), the escort joining, the second wind and the counterattack. Regen
// is counted from the boss's `regenAt` clock, which only moves forward with
// a conditional update in the heal's own transaction, so a run that overlaps
// another or repeats changes nothing twice. Regen lands at most once an hour
// (and at the end of a turn), one heal line each.
import {
	LEGEND_PHASES,
	type LegendFall,
	legendAwakeFrom,
	legendCounterattackHeal,
	legendEscortHeal,
	legendHealConfig,
	legendHealNumber,
	legendOrderDay,
	legendPhaseOf,
	legendRegenHeal,
	legendSecondWind,
	type RotationTurn,
	rotationTurnAt,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendLedgerModel,
	LegendOrderModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { pendingLegendDeltas } from "./fold";
import { afterLegendHeals, type HealRow, writeLegendHeal } from "./heal";
import { counterattackPrevented, writeHealPrevented } from "./heal-prevented";
import { legendTitle, postLegendNews } from "./news";
import { huntAt } from "./roster";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;

export interface TickBoss {
	_id: Id;
	beatenAt?: Date | null;
	counterDay?: number | null;
	damage: number;
	escortHp?: number | null;
	escortMaxHp?: number | null;
	maxHealth: number;
	name: string;
	phase?: string;
	regenAt?: Date | null;
	sabotagedAt?: Date | null;
	secondWindAt?: Date | null;
	slot: number;
	wakesAt: Date;
}

interface TickHunt {
	_id: Id;
	endsAt: Date;
	launchAt: Date;
}

const TICK_FIELDS = {
	beatenAt: 1,
	counterDay: 1,
	damage: 1,
	escortHp: 1,
	escortMaxHp: 1,
	maxHealth: 1,
	name: 1,
	phase: 1,
	regenAt: 1,
	sabotagedAt: 1,
	secondWindAt: 1,
	slot: 1,
	wakesAt: 1,
} as const;

/**
 * The regen window of a legend in one of its turns: from its clock (or the
 * turn's start, or its wake) to now or the turn's end. Null while there is
 * less than an hour to count and the turn is still on.
 */
export function legendRegenWindow(
	boss: { regenAt?: Date | null; wakesAt: Date },
	turn: { endsAt: Date; startsAt: Date },
	now: Date
): { from: Date; to: Date } | null {
	const from = Math.max(
		boss.regenAt?.getTime() ?? 0,
		turn.startsAt.getTime(),
		legendAwakeFrom(boss.wakesAt).getTime()
	);
	const to = Math.min(now.getTime(), turn.endsAt.getTime());
	if (to <= from) {
		return null;
	}
	if (to - from < HOUR_MS && to < turn.endsAt.getTime()) {
		return null;
	}
	return { from: new Date(from), to: new Date(to) };
}

/** Regen (and the escort's heal) of one turn window, once. */
async function regenTurn(
	boss: TickBoss,
	turn: RotationTurn,
	now: Date
): Promise<(HealRow | null)[]> {
	const window = legendRegenWindow(boss, turn, now);
	if (!window) {
		return [];
	}
	const config = legendHealConfig(boss.slot);
	const elapsed = window.to.getTime() - window.from.getTime();
	const sabotaged = Boolean(boss.sabotagedAt);
	const phase = legendPhaseOf(boss.phase);
	const at = window.to.getTime();
	const was = boss.regenAt ?? null;
	const regenAmount = legendRegenHeal(
		config,
		boss.maxHealth,
		phase,
		elapsed,
		sabotaged
	);
	const escortAmount =
		config.escort && (boss.escortHp ?? 0) > 0
			? legendEscortHeal(config.escort, boss.maxHealth, elapsed)
			: 0;
	const rows = await withTransaction(async (session) => {
		const res = await LegendBossModel.updateOne(
			{ _id: boss._id, beatenAt: null, regenAt: was },
			{ $set: { regenAt: window.to } },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return [];
		}
		const regen = await writeLegendHeal(
			boss,
			{
				amount: regenAmount,
				key: `${String(boss._id)}:regen:${at}`,
				label: sabotaged
					? `${config.regen.label}, sabotaged (twice as fast)`
					: config.regen.label,
				source: sabotaged ? "sabotage" : "regen",
			},
			now,
			session
		);
		const escort = await writeLegendHeal(
			boss,
			{
				amount: escortAmount,
				key: `${String(boss._id)}:escort:${at}`,
				label: config.escort?.name ?? "Healer escort",
				source: "escort",
			},
			now,
			session
		);
		return [regen, escort];
	});
	boss.regenAt = window.to;
	return rows;
}

/** The healer escort joins once, when the legend reaches its phase. */
async function escortJoins(boss: TickBoss, now: Date): Promise<void> {
	const { escort } = legendHealConfig(boss.slot);
	const phase = legendPhaseOf(boss.phase);
	if (
		!escort ||
		(boss.escortMaxHp ?? null) !== null ||
		LEGEND_PHASES.indexOf(phase) < LEGEND_PHASES.indexOf(escort.phase)
	) {
		return;
	}
	const hp = Math.max(1, Math.round(boss.maxHealth * escort.hpShare));
	const res = await LegendBossModel.updateOne(
		{ _id: boss._id, beatenAt: null, escortMaxHp: null },
		{ $set: { escortHp: hp, escortMaxHp: hp } }
	);
	if (res.modifiedCount !== 1) {
		return;
	}
	boss.escortHp = hp;
	boss.escortMaxHp = hp;
	const title = legendTitle(boss);
	const perHour = legendHealNumber(boss.maxHealth * escort.healPerHour);
	const bonus = legendHealNumber(boss.maxHealth * escort.killBonus);
	const share = Math.round(escort.damageShare * 100);
	await postLegendNews(
		{
			key: `${String(boss._id)}:escort`,
			site: true,
			text: `${title} calls in a healer escort: ${escort.name} (${legendHealNumber(hp)} HP) heals it ${perHour} HP an hour. ${share}% of your damage hits the escort until it falls, and killing it deals ${bonus} bonus damage.`,
			title: `${escort.name} escorts ${title}`,
		},
		now
	);
}

/** Once per legend: below the line it heals back up, unless its order was filled first. */
async function secondWind(
	boss: TickBoss,
	hunt: TickHunt,
	now: Date
): Promise<HealRow | null> {
	if (boss.secondWindAt) {
		return null;
	}
	const config = legendHealConfig(boss.slot);
	const pending = await pendingLegendDeltas([boss._id]);
	const damage = boss.damage + (pending.get(String(boss._id)) ?? 0);
	const peek = legendSecondWind(config, damage, boss.maxHealth, false, false);
	if (!peek.spent) {
		return null;
	}
	const filled = await LegendOrderModel.exists({
		bossId: boss._id,
		code: config.secondWind.order,
		day: legendOrderDay(hunt.launchAt, now),
		status: "filled",
	});
	const wind = legendSecondWind(
		config,
		damage,
		boss.maxHealth,
		false,
		Boolean(filled)
	);
	const row = await withTransaction(async (session) => {
		const res = await LegendBossModel.updateOne(
			{ _id: boss._id, beatenAt: null, secondWindAt: null },
			{ $set: { secondWindAt: now } },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return null;
		}
		if (wind.prevented) {
			// The heal it would have done (#1002): a healPrevented ledger row.
			await writeHealPrevented(
				boss._id,
				{
					amount: peek.heal,
					at: now,
					code: "second_wind",
					key: `${String(boss._id)}:second_wind:prevented`,
				},
				session
			);
			return null;
		}
		return await writeLegendHeal(
			boss,
			{
				amount: wind.heal,
				key: `${String(boss._id)}:second_wind`,
				label: `second wind (back to ${Math.round(config.secondWind.to * 100)}%)`,
				source: "second_wind",
			},
			now,
			session
		);
	});
	boss.secondWindAt = now;
	if (wind.prevented) {
		await postLegendNews(
			{
				key: `${String(boss._id)}:second_wind:stopped`,
				site: true,
				text: `${legendTitle(boss)} tried to catch its second wind, but today's robot order was already filled. No heal.`,
				title: `Second wind stopped on ${legendTitle(boss)}`,
			},
			now
		);
	}
	return row;
}

/** Community damage on a legend in a time range (the ledger, #870). */
async function damageBetween(
	bossId: Id,
	from: Date,
	to: Date
): Promise<number> {
	const rows = await LegendLedgerModel.aggregate<{ amount: number }>([
		{
			$match: {
				amount: { $gt: 0 },
				bossId,
				// Healing prevented never touched the bar: not damage.
				kind: { $ne: "healPrevented" },
				minute: { $gte: from, $lt: to },
			},
		},
		{ $group: { _id: null, amount: { $sum: "$amount" } } },
	]);
	return rows[0]?.amount ?? 0;
}

/** After a quiet order day (less damage than the line) the legend heals a chunk, once a day. */
async function counterattack(
	boss: TickBoss,
	hunt: TickHunt,
	now: Date
): Promise<HealRow | null> {
	const day = legendOrderDay(hunt.launchAt, now) - 1;
	if (day < 0 || (boss.counterDay ?? -1) >= day) {
		return null;
	}
	const start = new Date(hunt.launchAt.getTime() + day * DAY_MS);
	const end = new Date(start.getTime() + DAY_MS);
	// Only a day it was awake from the start counts.
	const fullDay = legendAwakeFrom(boss.wakesAt) <= start;
	const dealt = fullDay ? await damageBetween(boss._id, start, end) : 0;
	const config = legendHealConfig(boss.slot);
	const heal = fullDay
		? legendCounterattackHeal(config, boss.maxHealth, dealt)
		: 0;
	const row = await withTransaction(async (session) => {
		const res = await LegendBossModel.updateOne(
			{
				$or: [{ counterDay: null }, { counterDay: { $lt: day } }],
				_id: boss._id,
				beatenAt: null,
			},
			{ $set: { counterDay: day } },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return null;
		}
		if (fullDay && heal === 0) {
			// A busy day held it off (#1002): a healPrevented ledger row.
			await writeHealPrevented(
				boss._id,
				{
					amount: counterattackPrevented(boss.slot, boss.maxHealth),
					at: now,
					code: "counterattack",
					key: `${String(boss._id)}:counterattack:${day}:prevented`,
				},
				session
			);
			return null;
		}
		return await writeLegendHeal(
			boss,
			{
				amount: heal,
				key: `${String(boss._id)}:counterattack:${day}`,
				label: `counterattack after a quiet day (${legendHealNumber(dealt)} damage dealt)`,
				source: "counterattack",
			},
			now,
			session
		);
	});
	boss.counterDay = day;
	return row;
}

/** One legend's heals this run. */
async function healLegend(
	boss: TickBoss,
	hunt: TickHunt,
	legends: readonly LegendFall[],
	now: Date
): Promise<(HealRow | null)[]> {
	await escortJoins(boss, now);
	const turn = rotationTurnAt(now, legends);
	const before = rotationTurnAt(new Date(turn.startsAt.getTime() - 1), legends);
	const rows: (HealRow | null)[] = [];
	for (const t of [before, turn]) {
		if (t.slot === boss.slot) {
			// biome-ignore lint/performance/noAwaitInLoops: two turns, in order (the clock moves forward)
			rows.push(...(await regenTurn(boss, t, now)));
		}
	}
	rows.push(await counterattack(boss, hunt, now));
	rows.push(await secondWind(boss, hunt, now));
	return rows;
}

/** The `legends-fold` job's heal step. */
export async function runLegendHeals(
	now: Date = new Date()
): Promise<{ healed: number }> {
	const hunt = await huntAt(now);
	if (!hunt || hunt.endsAt <= now) {
		return { healed: 0 };
	}
	const bosses = await LegendBossModel.find(
		{ hunt: hunt._id },
		TICK_FIELDS
	).lean<(LegendFall & TickBoss)[]>();
	const rows: (HealRow | null)[] = [];
	for (const boss of bosses) {
		if (!boss.beatenAt && legendAwakeFrom(boss.wakesAt) <= now) {
			// biome-ignore lint/performance/noAwaitInLoops: seven legends at most, one at a time
			rows.push(...(await healLegend(boss, hunt, bosses, now)));
		}
	}
	return { healed: await afterLegendHeals(rows) };
}
