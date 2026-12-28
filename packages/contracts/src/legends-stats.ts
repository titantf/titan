// The Legends contribution ledger (#870), read side: the statement of a
// legend (its ledger rows), the full leaderboard, a legend's stats (damage by
// class, weapon, server, team, mode and map, over time, the final blow, how
// many took part), a player's stats (per legend and in all, rank and
// percentile, best minute, favourite class and weapon, servers, a timeline
// and the loot of #863) and the admin CSV export. Read by
// apps/server/src/services/legends/stats-read.ts, mounted at
// /api/legends/stats and /api/legends/admin/ledger (routes/legends-stats.ts).
//
// "Damage" here is a player's pool taken: every ledger amount with a player
// (hits, other play, kills, assists, über, robot kills), the same thing
// `legends_damage` counts. Heals and filled orders have no player.
import { z } from "zod";

import { legendBadgeSchema } from "./legends-badges";
import { LEGEND_COUNT } from "./legends-hunt";
import { LEGEND_LEDGER_KINDS } from "./legends-ledger";
import { MAX_LIMIT, MAX_PAGE } from "./pagination";
import { steamId64Schema } from "./tf2-shared/ids";

/** Timeline buckets: a point per UTC minute, hour or day. */
export const LEGEND_TIMELINE_UNITS = ["minute", "hour", "day"] as const;
export type LegendTimelineUnit = (typeof LEGEND_TIMELINE_UNITS)[number];
/** Points per timeline at most (the newest ones; `truncated` says so). */
export const LEGEND_TIMELINE_MAX_POINTS = 1000;
/** Rows per breakdown at most (by damage; weapons and maps can be many). */
export const LEGEND_BREAKDOWN_MAX = 50;
/** Rows of the top list in a legend's stats. */
export const LEGEND_STATS_TOP = 10;
/** Default page size of the leaderboard and the ledger. */
export const LEGEND_STATS_PAGE = 50;

/** Leaderboard sorts; the rank is always by damage. */
export const LEGEND_BOARD_SORTS = [
	"damage",
	"kills",
	"assists",
	"ubers",
	"legendKills",
	"events",
	"lastAt",
] as const;
export type LegendBoardSort = (typeof LEGEND_BOARD_SORTS)[number];
export const LEGEND_SORT_ORDERS = ["desc", "asc"] as const;
export type LegendSortOrder = (typeof LEGEND_SORT_ORDERS)[number];

/* --------------------------------- helpers --------------------------------- */

/**
 * Where a rank sits among `participants` (pure):
 * - `percentile`: the share of the others this player out-damaged, 0..100
 *   (rank 1 = 100, last = 0; alone = 100), floored to 0.1;
 * - `topPercent`: "top x%", rank / participants, rounded up to 0.1.
 */
export function legendPercentile(
	rank: number,
	participants: number
): { percentile: number; topPercent: number } {
	if (participants <= 0 || rank <= 0) {
		return { percentile: 0, topPercent: 100 };
	}
	const r = Math.min(rank, participants);
	const percentile =
		participants === 1
			? 100
			: Math.floor((1000 * (participants - r)) / (participants - 1)) / 10;
	const topPercent = Math.min(100, Math.ceil((1000 * r) / participants) / 10);
	return { percentile, topPercent };
}

/** `part` of `total` as 0..1, 4 decimals; 0 without a total (pure). */
export function legendShare(part: number, total: number): number {
	if (!(total > 0 && part > 0)) {
		return 0;
	}
	return Math.round((10_000 * Math.min(part, total)) / total) / 10_000;
}

/* --------------------------------- queries --------------------------------- */

const seasonSchema = z.coerce.number().int().min(1).max(1000);
const slotSchema = z.coerce.number().int().min(1).max(LEGEND_COUNT);
const limitSchema = z.coerce
	.number()
	.int()
	.min(1)
	.max(MAX_LIMIT)
	.default(LEGEND_STATS_PAGE);

/** `GET /api/legends/stats/:slot?season&unit`. */
export const legendBossStatsQuerySchema = z.object({
	/** Season of the legend; the latest hunt's when left out. */
	season: seasonSchema.optional(),
	unit: z.enum(LEGEND_TIMELINE_UNITS).default("hour"),
});

/** `GET /api/legends/stats/:slot/players?season&page&limit&sort&order`. */
export const legendBoardQuerySchema = z.object({
	limit: limitSchema,
	order: z.enum(LEGEND_SORT_ORDERS).default("desc"),
	page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
	season: seasonSchema.optional(),
	sort: z.enum(LEGEND_BOARD_SORTS).default("damage"),
});
export type LegendBoardQuery = z.infer<typeof legendBoardQuerySchema>;

/** `GET /api/legends/stats/:slot/ledger?season&cursor&limit&steamId&kind`. */
export const legendLedgerQuerySchema = z.object({
	cursor: z.string().max(512).optional(),
	kind: z.enum(LEGEND_LEDGER_KINDS).optional(),
	limit: limitSchema,
	season: seasonSchema.optional(),
	steamId: steamId64Schema.optional(),
});
export type LegendLedgerQuery = z.infer<typeof legendLedgerQuerySchema>;

export const legendStatsPlayerParamSchema = z.object({
	steamId: steamId64Schema,
});

/**
 * `GET /api/legends/stats/players/:steamId?season&slot&unit`: every legend
 * the player hit (no query), one season (`season`), or one legend (`slot`,
 * of `season` or the latest hunt).
 */
export const legendPlayerStatsQuerySchema = z.object({
	season: seasonSchema.optional(),
	slot: slotSchema.optional(),
	/** Default: `hour` for one legend, `day` otherwise. */
	unit: z.enum(LEGEND_TIMELINE_UNITS).optional(),
});
export type LegendPlayerStatsQuery = z.infer<
	typeof legendPlayerStatsQuerySchema
>;

/** `GET /api/legends/admin/ledger/:slot?season` (CSV). */
export const legendLedgerExportQuerySchema = z.object({
	season: seasonSchema.optional(),
});

/* -------------------------------- responses -------------------------------- */

/** A player as the stats show them; a private profile has no name or id. */
export const legendStatsPlayerSchema = z.object({
	avatar: z.string(),
	name: z.string(),
	/** Null for a player whose profile is private. */
	steamId: z.string().nullable(),
});
export type LegendStatsPlayer = z.infer<typeof legendStatsPlayerSchema>;

/** A game server of the ledger. */
export const legendServerRefSchema = z.object({
	id: z.string(),
	/** `#<number> (<region>)`, or "Server" when it is gone. */
	label: z.string(),
	region: z.string().nullable(),
});

/** One row of a breakdown (by class, weapon, server, team, mode or map). */
export const legendBreakdownRowSchema = z.object({
	damage: z.number().int(),
	events: z.number().int(),
	/** The class, weapon item index, server id, team, mode or map; null = not known. */
	key: z.string().nullable(),
	/** Text to show: the key, the server's label, or "Unknown". */
	label: z.string(),
	/** Share of the damage of the breakdown, 0..1. */
	share: z.number(),
});
export type LegendBreakdownRow = z.infer<typeof legendBreakdownRowSchema>;

export const legendBossBreakdownRowSchema = legendBreakdownRowSchema.extend({
	/** Players with damage in this row. */
	players: z.number().int(),
});

export const legendTimelinePointSchema = z.object({
	/** Start of the bucket (UTC). */
	at: z.string(),
	damage: z.number().int(),
	/** Ledger rows' events (hits and plays folded into them). */
	events: z.number().int(),
	/** The legend healed (lost waves, missed orders), as a positive number. */
	healed: z.number().int(),
	/** Filled orders' share of the bar. */
	orders: z.number().int(),
	/** Players with damage in the bucket. */
	players: z.number().int(),
});

export const legendTimelineSchema = z.object({
	/** Oldest first. */
	points: z.array(legendTimelinePointSchema),
	/** True when older points were left out (more than the cap). */
	truncated: z.boolean(),
	unit: z.enum(LEGEND_TIMELINE_UNITS),
});
export type LegendTimeline = z.infer<typeof legendTimelineSchema>;

/** Counts of one player (or everyone) from the ledger. */
const legendTallySchema = z.object({
	assists: z.number().int(),
	damage: z.number().int(),
	events: z.number().int(),
	kills: z.number().int(),
	legendKills: z.number().int(),
	ubers: z.number().int(),
});

/** One row of the full leaderboard. */
export const legendBoardRowSchema = legendTallySchema.extend({
	firstAt: z.string(),
	lastAt: z.string(),
	player: legendStatsPlayerSchema,
	/** By damage, 1 = most; ties share a rank. */
	rank: z.number().int(),
	/** Share of all players' damage on the legend, 0..1. */
	share: z.number(),
});
export type LegendBoardRow = z.infer<typeof legendBoardRowSchema>;

const legendRefSchema = z.object({
	beaten: z.boolean(),
	name: z.string(),
	season: z.number().int(),
	slot: z.number().int(),
});

/** `GET /api/legends/stats/:slot`: a legend's stats. */
export const legendBossStatsSchema = legendRefSchema.extend({
	beatenAt: z.string().nullable(),
	byClass: z.array(legendBossBreakdownRowSchema),
	byMap: z.array(legendBossBreakdownRowSchema),
	byMode: z.array(legendBossBreakdownRowSchema),
	byServer: z.array(legendBossBreakdownRowSchema),
	byTeam: z.array(legendBossBreakdownRowSchema),
	/** Weapon item indexes (`key`) as the plugin sends them. */
	byWeapon: z.array(legendBossBreakdownRowSchema),
	/** Who landed the killing blow (null while it stands). */
	finalBlow: legendStatsPlayerSchema.nullable(),
	/** First and last minute in the ledger (null before any). */
	firstAt: z.string().nullable(),
	lastAt: z.string().nullable(),
	maxHealth: z.number().int(),
	/** Players with damage on it. */
	participants: z.number().int(),
	timeline: legendTimelineSchema,
	/** The top 10 by damage (the full board is `/players`). */
	top: z.array(legendBoardRowSchema),
	totals: legendTallySchema.extend({
		healed: z.number().int(),
		/** Heals the community stopped before they landed (#1002), positive. */
		healPrevented: z.number().int(),
		orders: z.number().int(),
	}),
});
export type LegendBossStats = z.infer<typeof legendBossStatsSchema>;

/** `GET /api/legends/stats/:slot/players`: the full leaderboard, a page. */
export const legendBoardSchema = z.object({
	items: z.array(legendBoardRowSchema),
	legend: legendRefSchema,
	limit: z.number().int(),
	order: z.enum(LEGEND_SORT_ORDERS),
	page: z.number().int(),
	pages: z.number().int(),
	sort: z.enum(LEGEND_BOARD_SORTS),
	total: z.number().int(),
});
export type LegendBoard = z.infer<typeof legendBoardSchema>;

/** One ledger row: a player's (or the legend's) bucket of one UTC minute. */
export const legendLedgerEntrySchema = z.object({
	/** Pool change: positive for damage, negative for a heal. */
	amount: z.number(),
	/** The bucket's minute (UTC). */
	at: z.string(),
	className: z.string().nullable(),
	/** Law code (`boss_damage`, `kill`, `capture_point`), or null. */
	code: z.string().nullable(),
	events: z.number().int(),
	id: z.string(),
	kind: z.enum(LEGEND_LEDGER_KINDS),
	map: z.string().nullable(),
	mode: z.string().nullable(),
	/** Null for a heal or an order. */
	player: legendStatsPlayerSchema.nullable(),
	server: legendServerRefSchema.nullable(),
	team: z.string().nullable(),
	/** Raw amount behind it (kills, healing points, robot damage). */
	units: z.number(),
	/** Weapon item index as text. */
	weapon: z.string().nullable(),
});
export type LegendLedgerEntry = z.infer<typeof legendLedgerEntrySchema>;

/** `GET /api/legends/stats/:slot/ledger`: newest first, a cursor page. */
export const legendLedgerPageSchema = z.object({
	items: z.array(legendLedgerEntrySchema),
	legend: legendRefSchema,
	nextCursor: z.string().nullable(),
	/** Rows matching the filters, on the first page only. */
	total: z.number().int().optional(),
});
export type LegendLedgerPage = z.infer<typeof legendLedgerPageSchema>;

const rankSchema = z.object({
	participants: z.number().int(),
	percentile: z.number().nullable(),
	/** Null without damage. */
	rank: z.number().int().nullable(),
	topPercent: z.number().nullable(),
});

const bestSchema = z.object({
	at: z.string(),
	damage: z.number().int(),
	season: z.number().int(),
	slot: z.number().int(),
});

/** A player on one legend. */
export const legendPlayerLegendSchema = legendRefSchema
	.extend(legendTallySchema.shape)
	.extend(rankSchema.shape)
	.extend({
		/** When the legend fell (null while it stands). */
		beatenAt: z.string().nullable(),
		/** Their best UTC minute on it. */
		bestMinute: z
			.object({ at: z.string(), damage: z.number().int() })
			.nullable(),
		finalBlow: z.boolean(),
		firstAt: z.string(),
		lastAt: z.string(),
		/** Share of all players' damage on it, 0..1. */
		share: z.number(),
	});

export const legendPlayerServerSchema = legendBreakdownRowSchema.extend({
	lastAt: z.string(),
});

/** A player's legend loot (#863) in the scope. */
export const legendPlayerLootTallySchema = z.object({
	/** Credits in dollars. */
	credits: z.number(),
	/** Defeat payouts (a legend fell). */
	defeats: z.number().int(),
	drops: z.number().int(),
	gems: z.number().int(),
	/** Items, cards and crates. */
	items: z.number().int(),
	/** Robot drops. */
	robots: z.number().int(),
});

export const legendPlayerStatsBodySchema = z.object({
	/** Their legend badges (every legend, whatever the scope). */
	badges: z.array(legendBadgeSchema),
	/** Their best UTC minute (pool taken) in the scope. */
	bestMinute: bestSchema.nullable(),
	/** Their most damage on one robot life (from robot loot rows, #863). */
	bestRobotLife: bestSchema.nullable(),
	classes: z.array(legendBreakdownRowSchema),
	/** Most damage; null when the plugin never said. */
	favouriteClass: legendBreakdownRowSchema.nullable(),
	favouriteWeapon: legendBreakdownRowSchema.nullable(),
	firstAt: z.string().nullable(),
	lastAt: z.string().nullable(),
	/** One row per legend hit in the scope, by season then slot. */
	legends: z.array(legendPlayerLegendSchema),
	/** Null (hidden) when their items or profile are private, except to them and moderators. */
	loot: legendPlayerLootTallySchema.nullable(),
	maps: z.array(legendBreakdownRowSchema),
	/** Rank among everyone over the season's legends. */
	season: rankSchema
		.extend({ damage: z.number().int(), season: z.number().int() })
		.nullable(),
	servers: z.array(legendPlayerServerSchema),
	timeline: legendTimelineSchema,
	totals: legendTallySchema,
	weapons: z.array(legendBreakdownRowSchema),
});

/** `GET /api/legends/stats/players/:steamId`: a player's legend stats. */
export const legendPlayerStatsSchema = z.object({
	/** True when the profile is private (and `stats` null), except to them and moderators. */
	hidden: z.boolean(),
	player: legendStatsPlayerSchema,
	/** What the stats cover: all legends (both null), a season, or one legend. */
	scope: z.object({
		season: z.number().int().nullable(),
		slot: z.number().int().nullable(),
	}),
	stats: legendPlayerStatsBodySchema.nullable(),
	steamId: z.string(),
});
export type LegendPlayerStats = z.infer<typeof legendPlayerStatsSchema>;
export type LegendPlayerStatsBody = z.infer<typeof legendPlayerStatsBodySchema>;

/** The CSV export's columns, in order. */
export const LEGEND_LEDGER_CSV_COLUMNS = [
	"minute",
	"steamId",
	"userId",
	"kind",
	"code",
	"amount",
	"units",
	"events",
	"className",
	"weapon",
	"team",
	"serverId",
	"map",
	"mode",
] as const;
