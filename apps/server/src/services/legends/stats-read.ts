// The Legends contribution ledger (#870), the reads (routes/legends-stats.ts):
// a legend's statement (ledger rows, a cursor page), its full leaderboard (a
// numbered page, sortable), its stats (totals, breakdowns, a timeline, the
// final blow, the participants) and the admin CSV export; a player's stats
// are in stats-player.ts, the shared parts in stats-core.ts.
//
// A legend's board is one `$group` per player over its ledger, kept in memory
// for 30 s (10 min once it is beaten, when it can no longer change) and shared
// by the leaderboard, the stats' top 10 and every rank and percentile. Shapes
// and sorts are pure (stats-board.ts). A private profile shows as "A private
// player" to everybody but its owner and moderators; the board and the legend
// stats are the same for everybody.
import { legendLedgerKind } from "@hype/contracts/legends-ledger";
import {
	LEGEND_STATS_TOP,
	LEGEND_TIMELINE_MAX_POINTS,
	type LegendBoard,
	type LegendBoardQuery,
	type LegendBossStats,
	type LegendLedgerEntry,
	type LegendLedgerPage,
	type LegendLedgerQuery,
	type LegendTimelineUnit,
} from "@hype/contracts/legends-stats";
import { LegendLedgerModel } from "@hype/db";
import { cursorFilter, cursorPage, cursorRange } from "@hype/db/lib/pagination";

import type { HistoryViewer } from "../inventory/history-players";
import {
	type BreakdownGroup,
	breakdownOf,
	type LedgerCsvRow,
	ledgerCsvHeader,
	ledgerCsvLine,
	pageOf,
	serverLabel,
	sortBoard,
	type TimelineBucket,
	timelineOf,
} from "./stats-board";
import {
	boardRowView,
	cents,
	damageOf,
	hidesProfile,
	type Id,
	IS_PLAYER,
	int,
	legendFor,
	type ProfileLean,
	pipeline,
	playerView,
	profilesOf,
	rankedBoardOf,
	refOf,
	remember,
	type ServerLean,
	type StatsBoss,
	serverRef,
	serversOf,
	TALLY,
	type Tally,
	ttlOf,
} from "./stats-core";
import { legendWeaponLabels } from "./weapon-names";

/* -------------------------------- leaderboard ------------------------------- */

/** `GET /stats/:slot/players`: the full board, a page, in any order. */
export async function legendBoard(
	slot: number,
	q: LegendBoardQuery
): Promise<LegendBoard | null> {
	const boss = await legendFor(slot, q.season);
	if (!boss) {
		return null;
	}
	const ranked = await rankedBoardOf(boss);
	const sorted =
		q.sort === "damage" && q.order === "desc"
			? ranked
			: sortBoard(ranked, q.sort, q.order);
	const rows = pageOf(sorted, q.page, q.limit);
	const profiles = await profilesOf(rows.map((r) => r.steamId));
	const total = damageOf(ranked);
	return {
		items: rows.map((r) => boardRowView(r, total, profiles.get(r.steamId))),
		legend: refOf(boss),
		limit: q.limit,
		order: q.order,
		page: q.page,
		pages: Math.max(1, Math.ceil(ranked.length / q.limit)),
		sort: q.sort,
		total: ranked.length,
	};
}

/* -------------------------------- legend stats ------------------------------ */

const bossBreakdown = (field: string) => [
	{ $match: { steamId: { $ne: null } } },
	{
		$group: {
			_id: { k: `$${field}`, s: "$steamId" },
			damage: { $sum: "$amount" },
			events: { $sum: "$events" },
		},
	},
	{
		$group: {
			_id: "$_id.k",
			damage: { $sum: "$damage" },
			events: { $sum: "$events" },
			players: { $sum: { $cond: [{ $gt: ["$damage", 0] }, 1, 0] } },
		},
	},
];

const HEALED = {
	$sum: {
		$cond: [{ $eq: ["$kind", "heal"] }, { $multiply: ["$amount", -1] }, 0],
	},
};
const ORDERS = {
	$sum: { $cond: [{ $eq: ["$kind", "order"] }, "$amount", 0] },
};
/** Heals the community stopped (#1002), a positive number. */
const HEAL_PREVENTED = {
	$sum: { $cond: [{ $eq: ["$kind", "healPrevented"] }, "$amount", 0] },
};
const PLAYER_DAMAGE = { $sum: { $cond: [IS_PLAYER, "$amount", 0] } };

const bossTimeline = (unit: LegendTimelineUnit) => [
	{
		$group: {
			_id: {
				s: "$steamId",
				t: { $dateTrunc: { date: "$minute", timezone: "UTC", unit } },
			},
			damage: PLAYER_DAMAGE,
			events: { $sum: "$events" },
			healed: HEALED,
			orders: ORDERS,
		},
	},
	{
		$group: {
			_id: "$_id.t",
			damage: { $sum: "$damage" },
			events: { $sum: "$events" },
			healed: { $sum: "$healed" },
			orders: { $sum: "$orders" },
			players: {
				$sum: {
					$cond: [
						{ $and: [{ $gt: ["$_id.s", null] }, { $gt: ["$damage", 0] }] },
						1,
						0,
					],
				},
			},
		},
	},
	{ $sort: { _id: -1 } },
	{ $limit: LEGEND_TIMELINE_MAX_POINTS + 1 },
];

interface BossFacet {
	byClass: BreakdownGroup[];
	byMap: BreakdownGroup[];
	byMode: BreakdownGroup[];
	byServer: BreakdownGroup[];
	byTeam: BreakdownGroup[];
	byWeapon: BreakdownGroup[];
	timeline: TimelineBucket[];
	totals: (Tally & {
		healed: number;
		healPrevented: number;
		orders: number;
	})[];
}

const bossRows = (
	groups: readonly BreakdownGroup[],
	label?: (key: string) => string
) =>
	breakdownOf(groups, label).map(({ group, ...row }) => ({
		...row,
		players: int(group.players),
	}));

async function loadBossStats(
	boss: StatsBoss,
	unit: LegendTimelineUnit
): Promise<LegendBossStats> {
	const [[facet], ranked] = await Promise.all([
		LegendLedgerModel.aggregate<BossFacet>(
			pipeline([
				{ $match: { bossId: boss._id } },
				{
					$facet: {
						byClass: bossBreakdown("className"),
						byMap: bossBreakdown("map"),
						byMode: bossBreakdown("mode"),
						byServer: bossBreakdown("serverId"),
						byTeam: bossBreakdown("team"),
						byWeapon: bossBreakdown("weapon"),
						timeline: bossTimeline(unit),
						totals: [
							{
								$group: {
									_id: null,
									damage: PLAYER_DAMAGE,
									healed: HEALED,
									healPrevented: HEAL_PREVENTED,
									orders: ORDERS,
									...TALLY,
								},
							},
						],
					},
				},
			])
		).allowDiskUse(true),
		rankedBoardOf(boss),
	]);
	const top = ranked.slice(0, LEGEND_STATS_TOP);
	const finalBlowId = boss.finalBlow?.steamId ?? null;
	const [profiles, servers, weaponLabel] = await Promise.all([
		profilesOf([...top.map((e) => e.steamId), finalBlowId]),
		serversOf((facet?.byServer ?? []).map((g) => g._id)),
		legendWeaponLabels((facet?.byWeapon ?? []).map((g) => g._id)),
	]);
	const totals = facet?.totals[0];
	const total = damageOf(ranked);
	return {
		...refOf(boss),
		beatenAt: boss.beatenAt?.toISOString() ?? null,
		byClass: bossRows(facet?.byClass ?? []),
		byMap: bossRows(facet?.byMap ?? []),
		byMode: bossRows(facet?.byMode ?? []),
		byServer: bossRows(facet?.byServer ?? [], (id) =>
			serverLabel(servers.get(id))
		),
		byTeam: bossRows(facet?.byTeam ?? []),
		byWeapon: bossRows(facet?.byWeapon ?? [], weaponLabel),
		finalBlow: finalBlowId
			? playerView(finalBlowId, profiles.get(finalBlowId))
			: null,
		firstAt: totals?.firstAt?.toISOString() ?? null,
		lastAt: totals?.lastAt?.toISOString() ?? null,
		maxHealth: int(boss.maxHealth),
		participants: ranked.length,
		timeline: timelineOf(facet?.timeline ?? [], unit),
		top: top.map((e) => boardRowView(e, total, profiles.get(e.steamId))),
		totals: {
			assists: int(totals?.assists),
			damage: int(totals?.damage),
			events: int(totals?.events),
			healed: int(totals?.healed),
			healPrevented: int(totals?.healPrevented),
			kills: int(totals?.kills),
			legendKills: int(totals?.legendKills),
			orders: int(totals?.orders),
			ubers: int(totals?.ubers),
		},
	};
}

/** `GET /stats/:slot`: a legend's stats (kept in memory like its board). */
export async function legendBossStats(
	slot: number,
	q: { season?: number; unit: LegendTimelineUnit }
): Promise<LegendBossStats | null> {
	const boss = await legendFor(slot, q.season);
	if (!boss) {
		return null;
	}
	return await remember(
		`stats:${String(boss._id)}:${q.unit}`,
		ttlOf(boss),
		() => loadBossStats(boss, q.unit)
	);
}

/* ---------------------------------- ledger ---------------------------------- */

interface LedgerLean {
	_id: Id;
	amount: number;
	className?: string | null;
	code?: string | null;
	events?: number;
	kind?: string | null;
	map?: string | null;
	minute: Date;
	mode?: string | null;
	serverId?: Id | null;
	steamId?: string | null;
	team?: string | null;
	units?: number;
	userId?: Id | null;
	weapon?: string | null;
}

const LEDGER_FIELDS = {
	amount: 1,
	className: 1,
	code: 1,
	events: 1,
	kind: 1,
	map: 1,
	minute: 1,
	mode: 1,
	serverId: 1,
	steamId: 1,
	team: 1,
	units: 1,
	weapon: 1,
} as const;

function entryView(
	d: LedgerLean,
	profiles: Map<string, ProfileLean>,
	servers: Map<string, ServerLean>,
	viewer: HistoryViewer | null
): LegendLedgerEntry {
	return {
		amount: cents(d.amount),
		at: d.minute.toISOString(),
		className: d.className ?? null,
		code: d.code ?? null,
		events: int(d.events),
		id: String(d._id),
		kind: legendLedgerKind(d.kind, d.amount, Boolean(d.steamId)),
		map: d.map ?? null,
		mode: d.mode ?? null,
		player: d.steamId
			? playerView(d.steamId, profiles.get(d.steamId), viewer)
			: null,
		server: d.serverId ? serverRef(String(d.serverId), servers) : null,
		team: d.team ?? null,
		units: cents(d.units ?? 0),
		weapon: d.weapon ?? null,
	};
}

/**
 * `GET /stats/:slot/ledger`: the legend's statement, newest minute first,
 * by player and kind when asked. A private player's own rows are empty to
 * everyone else but moderators.
 */
export async function legendLedger(
	slot: number,
	q: LegendLedgerQuery,
	viewer: HistoryViewer | null
): Promise<LegendLedgerPage | null> {
	const boss = await legendFor(slot, q.season);
	if (!boss) {
		return null;
	}
	const legend = refOf(boss);
	if (q.steamId) {
		const profile = (await profilesOf([q.steamId])).get(q.steamId);
		if (hidesProfile(profile, viewer)) {
			return {
				items: [],
				legend,
				nextCursor: null,
				...(q.cursor ? {} : { total: 0 }),
			};
		}
	}
	const base = {
		bossId: boss._id,
		...(q.steamId ? { steamId: q.steamId } : {}),
		...(q.kind ? { kind: q.kind } : {}),
	};
	const [docs, total] = await Promise.all([
		LegendLedgerModel.find(
			{
				...base,
				...cursorRange(q.cursor, "minute", -1),
				...cursorFilter(q.cursor, "minute", -1),
			},
			LEDGER_FIELDS
		)
			.sort({ minute: -1, _id: -1 })
			.limit(q.limit + 1)
			.lean<LedgerLean[]>(),
		q.cursor ? undefined : LegendLedgerModel.countDocuments(base),
	]);
	const page = cursorPage(docs, q.limit, (d) => ({ id: d._id, v: d.minute }));
	const [profiles, servers] = await Promise.all([
		profilesOf(page.items.map((d) => d.steamId)),
		serversOf(page.items.map((d) => d.serverId)),
	]);
	return {
		items: page.items.map((d) => entryView(d, profiles, servers, viewer)),
		legend,
		nextCursor: page.nextCursor,
		...(total === undefined ? {} : { total }),
	};
}

/* ------------------------------- admin export ------------------------------- */

const CSV_BATCH = 500;

/**
 * The admin export: every ledger row of a legend as CSV, oldest first,
 * streamed from a cursor (the walk of `{ bossId, minute: -1, _id: -1 }`
 * backwards), so a long fight never sits in memory.
 */
export function legendLedgerCsv(bossId: Id): ReadableStream<Uint8Array> {
	const encoder = new TextEncoder();
	const cursor = LegendLedgerModel.find(
		{ bossId },
		{ ...LEDGER_FIELDS, userId: 1 }
	)
		.sort({ minute: 1, _id: 1 })
		.lean<LedgerCsvRow>()
		.cursor({ batchSize: CSV_BATCH });
	let started = false;
	return new ReadableStream<Uint8Array>({
		async cancel() {
			await cursor.close();
		},
		async pull(controller) {
			let chunk = started ? "" : ledgerCsvHeader();
			started = true;
			for (let n = 0; n < CSV_BATCH; n += 1) {
				// biome-ignore lint/performance/noAwaitInLoops: a cursor yields one row at a time
				const row = (await cursor.next()) as LedgerCsvRow | null;
				if (!row) {
					if (chunk) {
						controller.enqueue(encoder.encode(chunk));
					}
					await cursor.close();
					controller.close();
					return;
				}
				chunk += ledgerCsvLine(row);
			}
			controller.enqueue(encoder.encode(chunk));
		},
	});
}
