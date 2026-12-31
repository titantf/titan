// A player's Legends stats (#870), for `GET /stats/players/:steamId` in
// routes/legends-stats.ts: totals, breakdowns, a timeline, each legend's rank
// and their loot, which hides when their items are private (#863).
import {
	LEGEND_CLASS_LABEL,
	type LegendClass,
} from "@hype/contracts/legends-hunt";
import {
	LEGEND_TIMELINE_MAX_POINTS,
	type LegendPlayerStats,
	type LegendPlayerStatsBody,
	type LegendPlayerStatsQuery,
	type LegendTimelineUnit,
	legendPercentile,
	legendShare,
} from "@hype/contracts/legends-stats";
import { LegendBossModel, LegendLedgerModel, LegendLootModel } from "@hype/db";

import { type HistoryViewer, hidesItems } from "../inventory/history-players";
import { legendBadgesOf } from "./badges";
import { LEGEND_LOOT_TOPUP } from "./loot-grant";
import { latestHunt } from "./roster";
import {
	type BreakdownGroup,
	breakdownOf,
	mergeBoards,
	placeOf,
	type RankedEntry,
	rankBoard,
	serverLabel,
	type TimelineBucket,
	timelineOf,
} from "./stats-board";
import {
	BOSS_FIELDS,
	cents,
	damageOf,
	hidesProfile,
	type Id,
	int,
	legendFor,
	pipeline,
	playerView,
	profilesOf,
	rankedBoardOf,
	refOf,
	type StatsBoss,
	seesHidden,
	serversOf,
	TALLY,
	type Tally,
} from "./stats-core";
import { legendWeaponLabels } from "./weapon-names";

/* ------------------------------- player stats ------------------------------- */

const playerBreakdown = (field: string) => [
	{
		$group: {
			_id: `$${field}`,
			damage: { $sum: "$amount" },
			events: { $sum: "$events" },
			lastAt: { $max: "$minute" },
		},
	},
];

interface PlayerFacet {
	bestMinutes: { _id: Id; at: Date; damage: number }[];
	byBoss: (Tally & { _id: Id; damage: number })[];
	classes: BreakdownGroup[];
	maps: BreakdownGroup[];
	servers: BreakdownGroup[];
	timeline: TimelineBucket[];
	weapons: BreakdownGroup[];
}

interface LootFacet {
	best: { at: Date; bossId: Id; damage: number }[];
	drops: { _id: string; amount: number; n: number }[];
	moments: { _id: string; n: number }[];
}

const plainRows = (
	groups: readonly BreakdownGroup[],
	label?: (key: string) => string
) => breakdownOf(groups, label).map(({ group: _, ...row }) => row);

const classLabel = (key: string): string =>
	LEGEND_CLASS_LABEL[key as LegendClass] ?? key;

/** The scope of a player's stats: its legends, or null for every legend. */
async function scopeOf(q: LegendPlayerStatsQuery): Promise<{
	bosses: StatsBoss[] | null;
	season: number | null;
	slot: number | null;
} | null> {
	if (q.slot) {
		const boss = await legendFor(q.slot, q.season);
		return boss
			? { bosses: [boss], season: boss.season, slot: boss.slot }
			: null;
	}
	if (q.season) {
		const bosses = await LegendBossModel.find(
			{ season: q.season },
			BOSS_FIELDS
		).lean<StatsBoss[]>();
		return bosses.length ? { bosses, season: q.season, slot: null } : null;
	}
	return { bosses: null, season: null, slot: null };
}

interface SeasonBosses {
	bosses: StatsBoss[];
	season: number;
}

/** A season's legends, the latest hunt's by default (null without a season). */
async function seasonBossesOf(
	season: number | undefined
): Promise<SeasonBosses | null> {
	const s = season ?? (await latestHunt())?.season ?? null;
	if (s === null) {
		return null;
	}
	const bosses = await LegendBossModel.find({ season: s }, BOSS_FIELDS).lean<
		StatsBoss[]
	>();
	return { bosses, season: s };
}

type Boards = readonly RankedEntry[][];

/** The last merged board of each season, and the boards it was made from. */
const seasonBoards = new Map<number, { from: Boards; ranked: RankedEntry[] }>();

/**
 * A season's board: its legends' boards summed and ranked. It is kept only
 * while every legend's board is still the same one (the memo of rankedBoardOf),
 * so it is never older than a new sum of them (#4616).
 */
export function seasonBoardOf(season: number, boards: Boards): RankedEntry[] {
	const last = seasonBoards.get(season);
	if (
		last?.from.length === boards.length &&
		last.from.every((board, i) => board === boards[i])
	) {
		return last.ranked;
	}
	const ranked = rankBoard(mergeBoards(boards));
	// Only a season with legends is kept: any number can be asked for.
	if (boards.length > 0) {
		seasonBoards.set(season, { from: boards, ranked });
	}
	return ranked;
}

/** Rank among everyone over a season's legends (null without a season). */
async function seasonRankOf(
	steamId: string,
	of: SeasonBosses | null
): Promise<LegendPlayerStatsBody["season"]> {
	if (!of) {
		return null;
	}
	const merged = seasonBoardOf(
		of.season,
		await Promise.all(of.bosses.map((b) => rankedBoardOf(b)))
	);
	const place = placeOf(merged, steamId);
	const rank = place?.entry.rank ?? null;
	const pct = rank ? legendPercentile(rank, merged.length) : null;
	return {
		damage: int(place?.entry.damage),
		participants: merged.length,
		percentile: pct?.percentile ?? null,
		rank,
		season: of.season,
		topPercent: pct?.topPercent ?? null,
	};
}

const playerFacet = (unit: LegendTimelineUnit) => ({
	bestMinutes: [
		{
			$group: {
				_id: { b: "$bossId", m: "$minute" },
				damage: { $sum: "$amount" },
			},
		},
		{ $sort: { damage: -1 } },
		{
			$group: {
				_id: "$_id.b",
				at: { $first: "$_id.m" },
				damage: { $first: "$damage" },
			},
		},
	],
	byBoss: [
		{ $group: { _id: "$bossId", damage: { $sum: "$amount" }, ...TALLY } },
	],
	classes: playerBreakdown("className"),
	maps: playerBreakdown("map"),
	servers: playerBreakdown("serverId"),
	timeline: [
		{
			$group: {
				_id: { $dateTrunc: { date: "$minute", timezone: "UTC", unit } },
				damage: { $sum: "$amount" },
				events: { $sum: "$events" },
			},
		},
		{ $sort: { _id: -1 } },
		{ $limit: LEGEND_TIMELINE_MAX_POINTS + 1 },
	],
	weapons: playerBreakdown("weapon"),
});

const LOOT_FACET = {
	best: [
		{ $match: { moment: "robot" } },
		{ $sort: { damage: -1, createdAt: 1 } },
		{ $limit: 1 },
		{ $project: { at: "$createdAt", bossId: 1, damage: 1 } },
	],
	drops: [
		{ $unwind: "$drops" },
		{
			$group: {
				_id: "$drops.kind",
				amount: { $sum: { $ifNull: ["$drops.amount", 0] } },
				n: { $sum: 1 },
			},
		},
	],
	moments: [
		// The one-time top-up is no second defeat.
		{ $match: { life: { $ne: LEGEND_LOOT_TOPUP } } },
		{ $group: { _id: "$moment", n: { $sum: 1 } } },
	],
};

type BossRow = PlayerFacet["byBoss"][number];
type PlayerLegend = LegendPlayerStatsBody["legends"][number];

/** A player's row on one legend, with their rank on its board. */
async function playerLegendOf(
	steamId: string,
	row: BossRow,
	boss: StatsBoss,
	best: PlayerFacet["bestMinutes"][number] | undefined
): Promise<PlayerLegend> {
	const ranked = await rankedBoardOf(boss);
	const rank = placeOf(ranked, steamId)?.entry.rank ?? null;
	const pct = rank ? legendPercentile(rank, ranked.length) : null;
	return {
		...refOf(boss),
		assists: int(row.assists),
		beatenAt: boss.beatenAt ? boss.beatenAt.toISOString() : null,
		bestMinute: best
			? { at: best.at.toISOString(), damage: int(best.damage) }
			: null,
		damage: int(row.damage),
		events: int(row.events),
		finalBlow: boss.finalBlow?.steamId === steamId,
		firstAt: row.firstAt.toISOString(),
		kills: int(row.kills),
		lastAt: row.lastAt.toISOString(),
		legendKills: int(row.legendKills),
		participants: ranked.length,
		percentile: pct?.percentile ?? null,
		rank,
		share: legendShare(row.damage, damageOf(ranked)),
		topPercent: pct?.topPercent ?? null,
		ubers: int(row.ubers),
	};
}

/** The best minute over every legend in the scope. */
function bestMinuteOf(
	minutes: PlayerFacet["bestMinutes"],
	bossById: Map<string, StatsBoss>
): LegendPlayerStatsBody["bestMinute"] {
	let best: LegendPlayerStatsBody["bestMinute"] = null;
	for (const m of minutes) {
		const boss = bossById.get(String(m._id));
		if (boss && (best === null || m.damage > best.damage)) {
			best = {
				at: m.at.toISOString(),
				damage: int(m.damage),
				season: boss.season,
				slot: boss.slot,
			};
		}
	}
	return best;
}

function lootTallyOf(
	loot: LootFacet | undefined
): NonNullable<LegendPlayerStatsBody["loot"]> {
	const drops = new Map((loot?.drops ?? []).map((d) => [d._id, d]));
	const moments = new Map((loot?.moments ?? []).map((m) => [m._id, m.n]));
	const count = (kinds: string[]) =>
		kinds.reduce((s, k) => s + (drops.get(k)?.n ?? 0), 0);
	return {
		credits: cents((drops.get("credits")?.amount ?? 0) / 100),
		defeats: moments.get("defeat") ?? 0,
		drops: [...drops.values()].reduce((s, d) => s + d.n, 0),
		gems: int(drops.get("gems")?.amount),
		items: count(["card", "crate", "item"]),
		robots: moments.get("robot") ?? 0,
	};
}

function playerTotalsOf(byBoss: readonly BossRow[]) {
	const sum = (
		k: "assists" | "damage" | "events" | "kills" | "legendKills" | "ubers"
	) => int(byBoss.reduce((s, b) => s + b[k], 0));
	const times = byBoss.flatMap((b) => [
		b.firstAt.getTime(),
		b.lastAt.getTime(),
	]);
	return {
		firstAt: times.length ? new Date(Math.min(...times)).toISOString() : null,
		lastAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
		totals: {
			assists: sum("assists"),
			damage: sum("damage"),
			events: sum("events"),
			kills: sum("kills"),
			legendKills: sum("legendKills"),
			ubers: sum("ubers"),
		},
	};
}

/** The legends with these ids; only the ones `known` misses are read (#4616). */
async function bossesById(
	ids: readonly Id[],
	known: readonly StatsBoss[]
): Promise<Map<string, StatsBoss>> {
	const byId = new Map(known.map((b) => [String(b._id), b]));
	const missing = ids.filter((id) => !byId.has(String(id)));
	if (missing.length === 0) {
		return byId;
	}
	const rows = await LegendBossModel.find(
		{ _id: { $in: missing } },
		BOSS_FIELDS
	).lean<StatsBoss[]>();
	for (const boss of rows) {
		byId.set(String(boss._id), boss);
	}
	return byId;
}

async function loadPlayerBody(
	steamId: string,
	bossIds: Id[] | null,
	seasonBosses: SeasonBosses | null,
	unit: LegendTimelineUnit,
	showLoot: boolean
): Promise<LegendPlayerStatsBody> {
	const match = {
		steamId,
		...(bossIds ? { bossId: { $in: bossIds } } : {}),
	};
	const [[facet], [loot], season, badges] = await Promise.all([
		LegendLedgerModel.aggregate<PlayerFacet>(
			pipeline([{ $match: match }, { $facet: playerFacet(unit) }])
		).allowDiskUse(true),
		LegendLootModel.aggregate<LootFacet>(
			pipeline([{ $match: match }, { $facet: LOOT_FACET }])
		),
		seasonRankOf(steamId, seasonBosses),
		legendBadgesOf(steamId),
	]);
	const byBoss = facet?.byBoss ?? [];
	const minutes = facet?.bestMinutes ?? [];
	const robot = loot?.best[0];
	const [bossById, servers, weaponLabel] = await Promise.all([
		bossesById(
			[...byBoss.map((b) => b._id), ...(robot ? [robot.bossId] : [])],
			seasonBosses?.bosses ?? []
		),
		serversOf((facet?.servers ?? []).map((g) => g._id)),
		legendWeaponLabels((facet?.weapons ?? []).map((g) => g._id)),
	]);
	const bestById = new Map(minutes.map((m) => [String(m._id), m]));
	const legends = await Promise.all(
		byBoss.flatMap((row) => {
			const boss = bossById.get(String(row._id));
			return boss
				? [playerLegendOf(steamId, row, boss, bestById.get(String(row._id)))]
				: [];
		})
	);
	legends.sort((a, b) => a.season - b.season || a.slot - b.slot);
	const robotBoss = robot ? bossById.get(String(robot.bossId)) : undefined;
	const classes = plainRows(facet?.classes ?? [], classLabel);
	const weapons = plainRows(facet?.weapons ?? [], weaponLabel);
	return {
		...playerTotalsOf(byBoss),
		badges,
		bestMinute: bestMinuteOf(minutes, bossById),
		bestRobotLife:
			robot && robotBoss
				? {
						at: robot.at.toISOString(),
						damage: int(robot.damage),
						season: robotBoss.season,
						slot: robotBoss.slot,
					}
				: null,
		classes,
		favouriteClass: classes.find((c) => c.key !== null) ?? null,
		favouriteWeapon: weapons.find((w) => w.key !== null) ?? null,
		legends,
		loot: showLoot ? lootTallyOf(loot) : null,
		maps: plainRows(facet?.maps ?? []),
		season,
		servers: breakdownOf(facet?.servers ?? [], (id) =>
			serverLabel(servers.get(id))
		).map(({ group, ...row }) => ({
			...row,
			lastAt: (group.lastAt ?? new Date(0)).toISOString(),
		})),
		timeline: timelineOf(facet?.timeline ?? [], unit),
		weapons,
	};
}

/**
 * `GET /stats/players/:steamId`: a player's stats on every legend, a season
 * or one legend. Null when the season or legend asked for does not exist.
 */
export async function legendPlayerStats(
	steamId: string,
	q: LegendPlayerStatsQuery,
	viewer: HistoryViewer | null
): Promise<LegendPlayerStats | null> {
	const [scope, profiles, seasonBosses] = await Promise.all([
		scopeOf(q),
		profilesOf([steamId]),
		// The season of the scope: the one asked for, else the latest hunt's.
		seasonBossesOf(q.season),
	]);
	if (!scope) {
		return null;
	}
	const profile = profiles.get(steamId);
	const view = {
		player: playerView(steamId, profile, viewer),
		scope: { season: scope.season, slot: scope.slot },
		steamId,
	};
	if (hidesProfile(profile, viewer)) {
		return { ...view, hidden: true, stats: null };
	}
	const stats = await loadPlayerBody(
		steamId,
		scope.bosses ? scope.bosses.map((b) => b._id) : null,
		seasonBosses,
		q.unit ?? (scope.slot ? "hour" : "day"),
		!hidesItems(profile?.settings) || seesHidden(profile, viewer)
	);
	return { ...view, hidden: false, stats };
}
