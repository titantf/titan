// The whole economy's ledger for staff: every player's rows, newest first,
// each with its player (GET /api/admin/economy/ledger, and one country's at
// /api/admin/economy/countries/:country/ledger), and the chart of what came
// in and went out per day with the supply at each day's end.
//
// A country's rows: a country of at most `countryLimits.byId` players is read by
// its players' ids; a bigger one looks up each row's country, newest first,
// until the page is full.
import type {
	LedgerChart,
	LedgerItem,
	LedgerPlayer,
} from "@hype/contracts/ledger";
import type { CursorPage } from "@hype/contracts/pagination";
import {
	LedgerEntryModel,
	type mongoose,
	ProfileModel,
	XpEntryModel,
} from "@hype/db";
import { cursorPage } from "@hype/db/lib/pagination";

import { loadProfileCards } from "../core/user-cards";
import { chartZone, DAY_MS, dayKey, dayOf, dayStart } from "../core/zone-days";
import { cached } from "../stats/cache";
import {
	countriesOf,
	countryMatch,
	FLOWS_CACHE_MS,
	supplyNow,
} from "./economy";
import {
	assertRange,
	LEDGER_MAX_TIME_MS,
	type LedgerQuery,
	ledgerFilter,
	ledgerRows,
} from "./ledger";
import { type ChartQuery, chartWindow } from "./ledger-chart";
import { describeLedger } from "./ledger-text";

type ObjectId = mongoose.Types.ObjectId;

/** Countries up to `byId` players are filtered by player id (tests lower it). */
export const countryLimits = { byId: 5000 };
/** The economy reads more rows than one player's: allow a little longer. */
const ECONOMY_MAX_TIME_MS = 2 * LEDGER_MAX_TIME_MS;

/** How a country narrows ledger rows: a userId filter or a lookup stage. */
interface CountryScope {
	filter: Record<string, unknown>;
	stages: mongoose.PipelineStage[];
}

async function countryScope(country?: string): Promise<CountryScope> {
	if (!country) {
		return { filter: {}, stages: [] };
	}
	const players = await ProfileModel.find(countryMatch(country), { userId: 1 })
		.limit(countryLimits.byId + 1)
		.lean<{ userId: ObjectId }[]>()
		.exec();
	if (players.length <= countryLimits.byId) {
		return {
			filter: { userId: { $in: players.map((p) => p.userId) } },
			stages: [],
		};
	}
	const match = countryMatch(country);
	return {
		filter: {},
		stages: [
			{
				$lookup: {
					as: "_where",
					foreignField: "userId",
					from: ProfileModel.collection.name,
					localField: "userId",
					pipeline: [{ $project: { _id: 0, country: 1 } }],
				},
			},
			{
				$match: Object.fromEntries(
					Object.entries(match).map(([k, v]) => [`_where.${k}`, v])
				),
			},
			{ $project: { _where: 0 } },
		] as mongoose.PipelineStage[],
	};
}

async function playersOf(ids: string[]): Promise<Map<string, LedgerPlayer>> {
	const [cards, where] = await Promise.all([
		loadProfileCards(ids),
		countriesOf(ids),
	]);
	return new Map(
		ids.map((id) => {
			const card = cards.get(id);
			return [
				id,
				{
					avatar: card?.avatar ?? "",
					country: where.get(id) ?? "",
					id,
					name: card?.name ?? "",
				},
			];
		})
	);
}

/** Every player's rows (or one country's), newest first, with the player. */
export async function listEconomyLedger(
	query: LedgerQuery,
	country?: string
): Promise<CursorPage<LedgerItem>> {
	const filter = ledgerFilter(query);
	const scope = await countryScope(country);
	const rows = await ledgerRows(
		{ ...filter, ...scope.filter },
		query,
		scope.stages
	);
	const page = cursorPage(rows, query.limit, (r) => ({
		id: r._id,
		v: r.createdAt,
	}));
	const [items, players] = await Promise.all([
		describeLedger(page.items, "staff"),
		playersOf([...new Set(page.items.map((r) => String(r.userId)))]),
	]);
	return {
		items: items.map((item, i) => {
			const player = players.get(String(page.items[i]?.userId));
			return player ? { ...item, player } : item;
		}),
		nextCursor: page.nextCursor,
	};
}

interface DayFlow {
	day: string;
	in: number;
	out: number;
}

/**
 * The economy's chart of one currency: in and out per day of the caller's
 * zone (UTC without one), and the supply
 * (everything held, by the place) at each day's end: the supply now minus
 * the net of every row after that day. Read at most once a minute.
 */
export async function economyChart(
	query: ChartQuery,
	country?: string
): Promise<LedgerChart> {
	assertRange(query.from, query.to);
	const { currency, from, timezone, to } = query;
	const key = JSON.stringify([currency, from, to, timezone, country]);
	return await cached(`economy:chart:${key}`, FLOWS_CACHE_MS, () =>
		readChart(query, country, new Date())
	);
}

async function readChart(
	query: ChartQuery,
	country: string | undefined,
	now: Date
): Promise<LedgerChart> {
	const zone = chartZone(query.timezone);
	const { first, last } = chartWindow(query, now, zone);
	const end = dayStart(last + DAY_MS, zone);
	const xp = query.currency === "xp";
	const scope = await countryScope(country);
	const base = {
		...scope.filter,
		...(xp ? {} : { currency: query.currency }),
	};
	const run = <T>(stages: mongoose.PipelineStage[]) =>
		(xp
			? XpEntryModel.aggregate<T>([{ $match: base }, ...stages])
			: LedgerEntryModel.aggregate<T>([{ $match: base }, ...stages])
		)
			.allowDiskUse(true)
			.option({ maxTimeMS: ECONOMY_MAX_TIME_MS })
			.exec();
	// The time $match comes before the country stages (when any), so they
	// run on the window's rows only.
	const between = (from: number, to?: number) => [
		{
			$match: {
				createdAt: {
					$gte: new Date(from),
					...(to === undefined ? {} : { $lt: new Date(to) }),
				},
			},
		},
		...scope.stages,
	];
	const [days, afterWindow, supply] = await Promise.all([
		run<DayFlow>([
			...between(dayStart(first, zone), end),
			{
				$group: {
					_id: dayOf("$createdAt", zone),
					in: { $sum: { $max: ["$delta", 0] } },
					out: { $sum: { $max: [{ $multiply: ["$delta", -1] }, 0] } },
				},
			},
			{ $project: { _id: 0, day: "$_id", in: 1, out: 1 } },
		]),
		run<{ net: number }>([
			...between(end),
			{ $group: { _id: null, net: { $sum: "$delta" } } },
		]),
		supplyNow(country),
	]);
	const byDay = new Map(days.map((d) => [d.day, d]));
	// Walk back from the window's last day: each day ends with the supply now
	// minus everything that moved after it.
	let balance = supply[query.currency] - (afterWindow[0]?.net ?? 0);
	const out: LedgerChart["days"] = [];
	for (let at = last; at >= first; at -= DAY_MS) {
		const date = dayKey(at);
		const flow = byDay.get(date);
		out.push({ balance, date, in: flow?.in ?? 0, out: flow?.out ?? 0 });
		balance -= (flow?.in ?? 0) - (flow?.out ?? 0);
	}
	return { currency: query.currency, days: out.reverse() };
}
