// The community fight of Defeat the 7 Legends (#775, after Renown's community
// goal; the rules are pure in @hype/contracts/legends-fight):
// - orders: three a day for the legend at the front. Game events insert
//   `LegendOrderTick` rows; `runLegendFight` (the `legends-fold` job, every
//   10 min) folds them into `LegendOrder` (./order-ticks.ts), takes 2% off for a filled
//   order and heals a missed one's `healOnMiss` (./heal.ts, #1002);
// - the vote: 24 h from the wake, then the winner is written on the boss and
//   counts from then on (services/game/presentation-gamemodes/legends.ts);
// - contributor tiers: XP once per player when the legend falls or gets away
//   (`payLegendTiers` in ./tiers.ts, the hourly `legends-settle` job), with a
//   notification;
// - news of filled and missed orders and of the vote (./news.ts).
// Every step is idempotent (conditional updates, unique news keys), so an
// overlapping or repeated run changes nothing twice.
import {
	LEGEND_MODIFIER_INFO,
	LEGEND_MODIFIERS,
	LEGEND_ORDER_FILL_SHARE,
	LEGEND_ORDER_INFO,
	type LegendModifier,
	type LegendOrderCode,
	type LegendVoteInput,
	legendAwakeFrom,
	legendOrderCodes,
	legendOrderDay,
	legendOrderDayEnd,
	legendOrderIsLate,
	legendStatusAt,
	legendVoteClosesAt,
	legendVoteResult,
	rotationTurnAt,
} from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendDeltaModel,
	LegendHuntModel,
	LegendOrderModel,
	LegendVoteModel,
	type mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { HttpError } from "../../lib/errors";
import { requestLegendFold } from "./fold";
import {
	afterLegendHeals,
	announceSabotage,
	type HealRow,
	missedOrderHeal,
	sabotageAfterOrder,
	writeLegendHeal,
} from "./heal";
import { preventedOrderHeal } from "./heal-prevented";
import { legendTitle, postLegendNews } from "./news";
import { foldLegendOrderTicks, LEGEND_TICK_BATCH } from "./order-ticks";
import { legendsNotFound } from "./roster";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

export interface BossLite {
	_id: Id;
	beatenAt: Date | null;
	hunt: Id;
	maxHealth: number;
	name: string;
	slot: number;
	wakesAt: Date;
}

interface HuntLite {
	_id: Id;
	endsAt: Date;
	launchAt: Date;
}

/* --------------------------------- orders --------------------------------- */

async function latestHunt(): Promise<HuntLite | null> {
	return await LegendHuntModel.findOne({}, { endsAt: 1, launchAt: 1 })
		.sort({ season: -1 })
		.lean<HuntLite>();
}

export const BOSS_LITE = {
	beatenAt: 1,
	hunt: 1,
	maxHealth: 1,
	name: 1,
	slot: 1,
	wakesAt: 1,
} as const;

/** The rotation's target now (#871, legends-rotation.ts) if awake, or null. */
async function frontNow(hunt: HuntLite, now: Date): Promise<BossLite | null> {
	if (hunt.endsAt <= now) {
		return null;
	}
	const bosses = await LegendBossModel.find({ hunt: hunt._id }, BOSS_LITE).lean<
		BossLite[]
	>();
	const { slot } = rotationTurnAt(now, bosses);
	const boss = bosses.find((b) => b.slot === slot && !b.beatenAt);
	return boss && legendAwakeFrom(boss.wakesAt) <= now ? boss : null;
}

/** Today's three orders of the front legend exist (at 0). */
export async function ensureLegendOrders(
	now: Date = new Date()
): Promise<number> {
	const hunt = await latestHunt();
	const front = hunt ? await frontNow(hunt, now) : null;
	if (!(hunt && front)) {
		return 0;
	}
	const day = legendOrderDay(hunt.launchAt, now);
	const endsAt = legendOrderDayEnd(hunt.launchAt, day);
	const codes = legendOrderCodes(String(front._id), day);
	await LegendOrderModel.bulkWrite(
		codes.map((code) => ({
			updateOne: {
				filter: { bossId: front._id, code, day },
				update: {
					$setOnInsert: {
						endsAt,
						goal: LEGEND_ORDER_INFO[code].goal,
						progress: 0,
						status: "open",
					},
				},
				upsert: true,
			},
		})),
		{ ordered: false }
	);
	// A late order and one of the last day do nothing when missed: no threat.
	if (!legendOrderIsLate(now, endsAt) && hunt.endsAt > endsAt) {
		await announceSabotage(front, { day, endsAt }, now);
	}
	return codes.length;
}

interface OrderRow {
	_id: Id;
	bossId: Id;
	code: LegendOrderCode;
	createdAt: Date;
	day: number;
	endsAt: Date;
	goal: number;
	progress: number;
}

/**
 * Settle one order: `filled` (2% off the bar), `missed` (a heal) or
 * `closed` (nothing). The status change and the delta are one transaction.
 */
async function settleOrder(
	order: OrderRow,
	boss: BossLite,
	status: "closed" | "filled" | "missed",
	now: Date
): Promise<boolean> {
	const share = status === "filled" ? LEGEND_ORDER_FILL_SHARE : 0;
	let heal: HealRow | null = null;
	const changed = await withTransaction(async (session) => {
		heal = null;
		const res = await LegendOrderModel.updateOne(
			{ _id: order._id, status: "open" },
			{ $set: { settledAt: now, status } },
			{ session }
		);
		if (res.modifiedCount !== 1) {
			return false;
		}
		if (status === "missed" && !boss.beatenAt) {
			const input = missedOrderHeal(boss, order);
			heal = await writeLegendHeal(boss, input, now, session);
		}
		if (share !== 0 && !boss.beatenAt) {
			await LegendDeltaModel.create(
				[
					{
						// The ledger's kind and code (#870): a filled order or a heal.
						at: now,
						bossId: boss._id,
						code: order.code,
						delta: Math.round(boss.maxHealth * share),
						kind: "order",
						steamId: null,
						units: 1,
						userId: null,
					},
				],
				{ session }
			);
			await preventedOrderHeal(boss, order, now, session);
		}
		return true;
	});
	if (!changed || status === "closed") {
		return changed;
	}
	await sabotageAfterOrder(boss, order, status, now);
	await requestLegendFold(String(boss._id));
	await afterLegendHeals([heal]);
	const { label } = LEGEND_ORDER_INFO[order.code];
	await postLegendNews(
		status === "filled"
			? {
					key: `${String(order._id)}:filled`,
					site: true,
					text: `Order filled: ${label}. ${legendTitle(boss)} loses 2% of its health.`,
					title: `Order filled against ${legendTitle(boss)}`,
				}
			: {
					key: `${String(order._id)}:missed`,
					site: true,
					text: `Order missed: ${label}. ${legendTitle(boss)} heals.`,
					title: `Order missed against ${legendTitle(boss)}`,
				},
		now
	);
	return true;
}

/** How an open order settles now, or null while it stays open. */
function orderOutcome(
	order: OrderRow,
	boss: BossLite,
	hunt: HuntLite,
	now: Date
): "closed" | "filled" | "missed" | null {
	if (order.progress >= order.goal && !boss.beatenAt) {
		return "filled";
	}
	if (order.endsAt > now) {
		return null;
	}
	const late = legendOrderIsLate(order.createdAt, order.endsAt);
	const over = Boolean(boss.beatenAt) || hunt.endsAt <= order.endsAt;
	return late || over ? "closed" : "missed";
}

/** Fill orders that reached their goal; miss or close the ones whose day ended. */
export async function settleLegendOrders(
	now: Date = new Date()
): Promise<{ filled: number; missed: number }> {
	const open = await LegendOrderModel.find(
		{
			$or: [
				{ endsAt: { $lte: now } },
				{ $expr: { $gte: ["$progress", "$goal"] } },
			],
			status: "open",
		},
		{
			bossId: 1,
			code: 1,
			createdAt: 1,
			day: 1,
			endsAt: 1,
			goal: 1,
			progress: 1,
		}
	).lean<OrderRow[]>();
	if (open.length === 0) {
		return { filled: 0, missed: 0 };
	}
	const bosses = await LegendBossModel.find(
		{ _id: { $in: [...new Set(open.map((o) => String(o.bossId)))] } },
		BOSS_LITE
	).lean<BossLite[]>();
	const hunts = await LegendHuntModel.find(
		{ _id: { $in: bosses.map((b) => b.hunt) } },
		{ endsAt: 1, launchAt: 1 }
	).lean<HuntLite[]>();
	const bossOf = new Map(bosses.map((b) => [String(b._id), b]));
	const huntOf = new Map(hunts.map((h) => [String(h._id), h]));
	let filled = 0;
	let missed = 0;
	for (const order of open) {
		const boss = bossOf.get(String(order.bossId));
		const hunt = boss ? huntOf.get(String(boss.hunt)) : undefined;
		if (!(boss && hunt)) {
			continue;
		}
		const status = orderOutcome(order, boss, hunt, now);
		if (!status) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: a few orders a day, in order
		if (await settleOrder(order, boss, status, now)) {
			filled += status === "filled" ? 1 : 0;
			missed += status === "missed" ? 1 : 0;
		}
	}
	return { filled, missed };
}

/* ---------------------------------- vote ---------------------------------- */

/** Votes per modifier on some bosses. */
export async function legendVoteCounts(
	bossIds: readonly Id[]
): Promise<Map<string, Record<LegendModifier, number>>> {
	const out = new Map<string, Record<LegendModifier, number>>();
	if (bossIds.length === 0) {
		return out;
	}
	const rows = await LegendVoteModel.aggregate<{
		_id: { bossId: Id; choice: string };
		votes: number;
	}>([
		{ $match: { bossId: { $in: [...bossIds] } } },
		{
			$group: {
				_id: { bossId: "$bossId", choice: "$choice" },
				votes: { $sum: 1 },
			},
		},
	]);
	for (const row of rows) {
		const key = String(row._id.bossId);
		const counts = out.get(key) ?? { bounty: 0, rally: 0 };
		const choice = LEGEND_MODIFIERS.find((m) => m === row._id.choice);
		if (choice) {
			counts[choice] += row.votes;
		}
		out.set(key, counts);
	}
	return out;
}

/** Write the winner on every boss whose vote closed. */
export async function settleLegendVotes(
	now: Date = new Date()
): Promise<number> {
	const hunt = await latestHunt();
	if (!hunt) {
		return 0;
	}
	const closed = await LegendBossModel.find(
		{
			hunt: hunt._id,
			modifier: null,
			wakesAt: { $lte: new Date(now.getTime() - DAY_MS) },
		},
		BOSS_LITE
	).lean<BossLite[]>();
	const counts = await legendVoteCounts(closed.map((b) => b._id));
	let settled = 0;
	for (const boss of closed) {
		const votes = counts.get(String(boss._id)) ?? { bounty: 0, rally: 0 };
		const { headline, result, winner } = legendVoteResult(votes);
		// biome-ignore lint/performance/noAwaitInLoops: seven bosses at most
		const res = await LegendBossModel.updateOne(
			{ _id: boss._id, modifier: null },
			{ $set: { modifier: winner } }
		);
		if (res.modifiedCount !== 1) {
			continue;
		}
		settled += 1;
		if (!boss.beatenAt && hunt.endsAt > now) {
			await postLegendNews(
				{
					key: `${String(boss._id)}:vote`,
					site: true,
					text: `The vote on ${legendTitle(boss)} is in: ${result} ${LEGEND_MODIFIER_INFO[winner].text}`,
					title: `${legendTitle(boss)}: ${headline}`,
				},
				now
			);
		}
	}
	return settled;
}

export const legendVoteClosed = () =>
	new HttpError(
		409,
		"LEGENDS_VOTE_CLOSED",
		"The vote on this legend is not open"
	);

/**
 * One account's vote on a legend's modifier: open from its wake for 24 h
 * while the legend stands; a second vote replaces the first.
 */
export async function voteOnLegend(
	userId: Id,
	input: LegendVoteInput,
	now: Date = new Date()
): Promise<void> {
	const hunt = await latestHunt();
	const boss = hunt
		? await LegendBossModel.findOne(
				{ hunt: hunt._id, slot: input.slot },
				{ beatenAt: 1, modifier: 1, wakesAt: 1 }
			).lean<{
				_id: Id;
				beatenAt: Date | null;
				modifier?: string | null;
				wakesAt: Date;
			}>()
		: null;
	if (!(hunt && boss)) {
		throw legendsNotFound();
	}
	const open =
		legendStatusAt(boss, hunt.endsAt, now) === "awake" &&
		now < legendVoteClosesAt(boss.wakesAt) &&
		!boss.modifier;
	if (!open) {
		throw legendVoteClosed();
	}
	await LegendVoteModel.updateOne(
		{ bossId: boss._id, userId },
		{ $set: { choice: input.choice } },
		{ upsert: true }
	);
}

/* ----------------------------------- job ---------------------------------- */

/** The `legends-fold` job's fight step: orders and the vote. */
export async function runLegendFight(now: Date = new Date()): Promise<{
	filled: number;
	missed: number;
	ticks: number;
	votes: number;
}> {
	await ensureLegendOrders(now);
	let ticks = 0;
	for (;;) {
		// biome-ignore lint/performance/noAwaitInLoops: batches in order
		const folded = await foldLegendOrderTicks(now);
		ticks += folded;
		if (folded < LEGEND_TICK_BATCH) {
			break;
		}
	}
	const orders = await settleLegendOrders(now);
	const votes = await settleLegendVotes(now);
	return { ...orders, ticks, votes };
}
