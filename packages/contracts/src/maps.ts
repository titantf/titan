// Map database (/api/maps/*): one record per map (by BSP name), its pictures,
// its player rating and its play statistics. Shared by the server, the web
// app and the game plugins. Proposed by Design on 1 Dec 2026; Engineering owns
// the routes and may rename fields, as long as both sides import from here.
import { z } from "zod";

import {
	MAP_DEFAULT_SORT,
	MAP_LIST_MAX_LIMIT,
	MAP_LIST_PAGE_SIZE,
	MAP_MODES,
	MAP_NAME_RE,
	MAP_ROW_SIZE,
	MAP_ROWS,
	MAP_SEARCH_MAX,
	MAP_SORTS,
} from "./maps-limits";
import { MAP_VERSION_STATES } from "./maps-versions";

// Modes, sorts and modeOfMap live in ./maps-limits (zod-free, for client
// bundles); re-exported here next to the schemas.
export {
	MAP_MODES,
	MAP_NAME_RE,
	MAP_SORTS,
	type MapMode,
	type MapRow,
	type MapSort,
	modeOfMap,
} from "./maps-limits";

export const mapModeSchema = z.enum(MAP_MODES);

/** A BSP name in a route (`MAP_NAME_RE`), e.g. "cp_badlands". */
export const mapNameSchema = z
	.string()
	.trim()
	.regex(MAP_NAME_RE, "Invalid map name");
/** GET /api/maps/:name params. */
export const mapNameParamSchema = z.object({ name: mapNameSchema });

/**
 * One picture of a map.
 * - `spectator`: taken from one of the mapper's spectator cameras
 *   (`info_observer_point`, or `point_devshot_camera` when the map has them).
 * - `overview`: the top-down view, orthographic, with `overview` placement.
 * - `upload`: added by staff or the map's creator.
 * - `scraped`: the map's Steam Workshop screenshot or TF2 Wiki picture,
 *   stored on titan's media bucket (map stills backfill, #969). `camera`
 *   holds its credit line ("Steam Workshop: <item>", "TF2 Wiki: <file>").
 * - `menu`: the picture of the game's map menu packed in the map (a logo card
 *   or photo collage). Shown only when the map has no other picture.
 */
export const mapShotSchema = z.object({
	/** Camera name from the map (`targetname`), when it has one. */
	camera: z.string().nullable(),
	/** Pixels; 0 when unknown (a thumbnail staff pasted as a link). */
	height: z.number().int(),
	id: z.string(),
	kind: z.enum(["spectator", "overview", "upload", "scraped", "menu"]),
	/** Average colour, `#rrggbb`, painted while the picture loads. */
	tint: z.string().nullable(),
	/** When the picture was made (ISO); a new map version makes new ones. */
	takenAt: z.string(),
	url: z.string(),
	/** Pixels; 0 when unknown, like `height`. */
	width: z.number().int(),
});
export type MapShot = z.infer<typeof mapShotSchema>;

/**
 * Where the overview picture sits in the world, as TF2's own overview files
 * (`resource/overviews/<map>.txt`) describe it: world units of the top-left
 * corner, and world units per picture pixel. Used to plot heatmap points.
 */
export const mapOverviewSchema = z.object({
	posX: z.number(),
	posY: z.number(),
	rotate: z.boolean(),
	scale: z.number(),
	shot: mapShotSchema,
});
export type MapOverview = z.infer<typeof mapOverviewSchema>;

export const mapCreatorSchema = z.object({
	name: z.string(),
	/** Link to the creator's titan profile when they have an account. */
	profileUrl: z.string().nullable(),
	steamId: z.string().nullable(),
});
export type MapCreator = z.infer<typeof mapCreatorSchema>;

/**
 * Player rating, 1 to 5 stars. Only players with enough time on the map can
 * rate (`MAP_RATING_MIN_MINUTES`); one rating per player and map, changeable.
 */
export const MAP_RATING_MIN_MINUTES = 20;
export const mapRatingSchema = z.object({
	/** Mean of all ratings, 0 when there are none. */
	average: z.number(),
	count: z.number().int(),
	/** Count of 1, 2, 3, 4 and 5 star ratings, in that order. */
	distribution: z.tuple([
		z.number().int(),
		z.number().int(),
		z.number().int(),
		z.number().int(),
		z.number().int(),
	]),
});
export type MapRating = z.infer<typeof mapRatingSchema>;

/** Totals for one time window. Seconds and counts, never rounded hours. */
export const mapTotalsSchema = z.object({
	/** Rounds that ended with a winner or a stalemate. */
	rounds: z.number().int(),
	/** Mean round length in seconds, 0 without rounds. */
	roundSecondsAvg: z.number(),
	/** Player-seconds on the map (bots excluded). */
	secondsPlayed: z.number(),
	/** Joins of a player to a server while it ran the map. */
	sessions: z.number().int(),
	uniquePlayers: z.number().int(),
	wins: z.object({
		blu: z.number().int(),
		red: z.number().int(),
		stalemate: z.number().int(),
	}),
	kills: z.number().int(),
	deaths: z.number().int(),
	/** Control points, flags and payload finishes. */
	captures: z.number().int(),
	/** Highest human player count seen at once. */
	peakPlayers: z.number().int(),
});
export type MapTotals = z.infer<typeof mapTotalsSchema>;

export const TF2_CLASSES = [
	"scout",
	"soldier",
	"pyro",
	"demoman",
	"heavy",
	"engineer",
	"medic",
	"sniper",
	"spy",
] as const;
export const tf2ClassSchema = z.enum(TF2_CLASSES);

export const mapClassStatSchema = z.object({
	class: tf2ClassSchema,
	deaths: z.number().int(),
	kills: z.number().int(),
	secondsPlayed: z.number(),
});

/** One day (UTC) of play on the map. */
export const mapDaySchema = z.object({
	day: z.string(),
	peakPlayers: z.number().int(),
	secondsPlayed: z.number(),
	uniquePlayers: z.number().int(),
});

/**
 * One heatmap event: world units (x, y) and the TF2 team index of the player
 * it belongs to (2 RED, 3 BLU): the killer for kills, the victim for deaths,
 * the capping team for captures. The page paints RED and BLU apart.
 */
export const mapHeatPointSchema = z.tuple([
	z.number(),
	z.number(),
	z.union([z.literal(2), z.literal(3)]),
]);
export type MapHeatPoint = z.infer<typeof mapHeatPointSchema>;

/** Events placed on the overview, for the heatmap. */
export const mapHeatSchema = z.object({
	captures: z.array(mapHeatPointSchema),
	deaths: z.array(mapHeatPointSchema),
	kills: z.array(mapHeatPointSchema),
	/** How many events the arrays sample (they are capped server-side). */
	sampleOf: z.number().int(),
});

export const mapPlayerRowSchema = z.object({
	avatarUrl: z.string().nullable(),
	kills: z.number().int(),
	name: z.string(),
	rounds: z.number().int(),
	secondsPlayed: z.number(),
	steamId: z.string(),
	wins: z.number().int(),
});

export const mapRecordSchema = z.object({
	/** e.g. "fastest-round", "longest-round", "most-kills-life". */
	kind: z.string(),
	/** When it was set (ISO). */
	at: z.string(),
	player: mapPlayerRowSchema
		.pick({ avatarUrl: true, name: true, steamId: true })
		.nullable(),
	/** Seconds for times, a count for the rest. */
	value: z.number(),
});

/**
 * A map's card. Every number is measured: ratings from players, play from
 * the servers' 5-minute player samples and joins, "now" from the live servers.
 */
export const mapSummarySchema = z.object({
	addedAt: z.string().nullable(),
	cover: mapShotSchema.nullable(),
	/** Set by staff on the map's record; empty until they name someone. */
	creators: z.array(mapCreatorSchema),
	/**
	 * Last 30 UTC days, today included: player-seconds and the peak from the
	 * servers' player samples (bots excluded), unique players from joins.
	 */
	last30: mapTotalsSchema.pick({
		peakPlayers: true,
		secondsPlayed: true,
		uniquePlayers: true,
	}),
	mode: mapModeSchema,
	/** BSP name, e.g. "cp_badlands"; the key in every route. */
	name: z.string(),
	/** Human players on servers running it right now (bots excluded). */
	playersNow: z.number().int(),
	rating: mapRatingSchema,
	/** Listed servers with it in their rotation (the map pool they play). */
	rotationServers: z.number().int(),
	/** Live servers running it right now. */
	serversNow: z.number().int(),
	/** Display title, e.g. "Badlands"; staff can override it. */
	title: z.string(),
});
export type MapSummary = z.infer<typeof mapSummarySchema>;

/** One version of a map (`MapVersionState` in ./maps-versions). */
export const mapVersionRefSchema = z.object({
	/** BSP name, e.g. "mvm_swirl_rc7". */
	name: z.string(),
	/** The one our servers play is `current`, or the newest when none does. */
	state: z.enum(MAP_VERSION_STATES),
	/** "rc7"; "" when the name has none. */
	version: z.string(),
});
export type MapVersionRef = z.infer<typeof mapVersionRefSchema>;

/**
 * A map in the list, once for all its versions. The card is the current
 * version's (cover and creators another version's when it has none). Play time,
 * players and ratings count every version; `addedAt` is when the first of them
 * came to our servers. The list holds every map of the library, of the servers'
 * map pools and those our servers reported, played or not.
 */
export const mapListItemSchema = mapSummarySchema.extend({
	/** Player-seconds since play is recorded (bots excluded). */
	allTimeSeconds: z.number(),
	/** When the current version came, for a map that had an older one. */
	updatedAt: z.string().nullable(),
	/** Current first, then newest to oldest; empty when there is only one. */
	versions: z.array(mapVersionRefSchema),
	/** Player-seconds in the last 7 UTC days, today included (bots excluded). */
	weekSeconds: z.number(),
});
export type MapListItem = z.infer<typeof mapListItemSchema>;

/** A version on the map page, with its own rating and play time. */
export const mapVersionSchema = mapVersionRefSchema.extend({
	rating: mapRatingSchema.pick({ average: true, count: true }),
	/** Listed servers with it in their rotation. */
	rotationServers: z.number().int(),
	/** Player-seconds, all time (bots excluded). */
	secondsPlayed: z.number(),
});
export type MapVersion = z.infer<typeof mapVersionSchema>;

/**
 * The signed-in player's own numbers on this map, for a signed-in read of
 * its own (GET /api/maps/:name/mine, requireUser). Never part of
 * `MapDetail`: that one is the same for everybody and shared by caches.
 */
export const mapMineSchema = z.object({
	canRate: z.boolean(),
	kills: z.number().int(),
	deaths: z.number().int(),
	lastPlayedAt: z.string().nullable(),
	/** Minutes still needed before the player can rate. */
	minutesToRate: z.number().int(),
	rating: z.number().int().min(1).max(5).nullable(),
	rounds: z.number().int(),
	secondsPlayed: z.number(),
	wins: z.number().int(),
});
export type MapMine = z.infer<typeof mapMineSchema>;

/**
 * GET /api/maps/:name: a map of the library, one our servers reported or one
 * of their map pools (public, the same for everybody). Every number is
 * measured: play time, peaks and the hour chart from the servers' 5-minute
 * player samples (bots excluded), joins and unique players from the join log,
 * rounds, wins, kills, captures and class time from the game plugin's events,
 * top players and records from the per-player counters the same events keep.
 */
export const mapDetailSchema = mapSummarySchema.extend({
	allTime: mapTotalsSchema,
	/** All time, classes with recorded time or fights only, in TF2's order. */
	byClass: z.array(mapClassStatSchema),
	/** Mean human players by UTC hour of day over the last 30 days (24 values). */
	byHour: z.array(z.number()).length(24),
	/** Last 90 UTC days, oldest first, today included (0 on a day without play). */
	daily: z.array(mapDaySchema),
	/** Set by staff on the map's record. */
	description: z.string().nullable(),
	/** The .bsp.bz2 on the servers' FastDL, for maps staff added to the library. */
	downloadUrl: z.string().nullable(),
	/** The MvM records list missions on it: a map of another mode can have some. */
	hasMissions: z.boolean(),
	heat: mapHeatSchema.nullable(),
	/** Last 30 UTC days, today included. */
	last30Full: mapTotalsSchema,
	overview: mapOverviewSchema.nullable(),
	records: z.array(mapRecordSchema),
	/** Approved pictures, newest first (the library thumbnail when none). */
	shots: z.array(mapShotSchema),
	/** Most time on the map, last 30 days. */
	topPlayers: z.array(mapPlayerRowSchema),
	/** Every version, like the list's; empty when this is the only one. */
	versions: z.array(mapVersionSchema),
	/** Set by staff on the map's record. */
	workshopId: z.string().nullable(),
});
export type MapDetail = z.infer<typeof mapDetailSchema>;

/** GET /api/maps?sort=&mode=&q=&cursor= (sorts in ./maps-limits) */
export const mapSortSchema = z.enum(MAP_SORTS);
/** How many maps of one mode match the search; feeds the mode filter chips. */
export const mapModeCountSchema = z.object({
	count: z.number().int(),
	mode: mapModeSchema,
});
export type MapModeCount = z.infer<typeof mapModeCountSchema>;
export const mapListSchema = z.object({
	items: z.array(mapListItemSchema),
	/**
	 * Maps per mode for the current `q`, ignoring `mode` (so every chip keeps
	 * its count while one is picked). Modes with no maps are left out.
	 */
	modes: z.array(mapModeCountSchema),
	nextCursor: z.string().nullable(),
	/** Maps matching `q` and `mode`, across all pages. */
	total: z.number().int(),
});
export type MapList = z.infer<typeof mapListSchema>;

/** GET /api/maps/rows: the rows above the full list. */
export const mapRowsSchema = z.object({
	/**
	 * The stretches of time play is recorded for, oldest first: what
	 * `allTimeSeconds` counts. `to` is null while it is still recorded.
	 */
	recorded: z.array(z.object({ from: z.string(), to: z.string().nullable() })),
	/** In page order; a row with too few maps (`MAP_ROW_MIN`) is left out. */
	rows: z.array(
		z.object({
			items: z.array(mapListItemSchema).max(MAP_ROW_SIZE),
			row: z.enum(MAP_ROWS),
		})
	),
});
export type MapRows = z.infer<typeof mapRowsSchema>;

/** GET /api/maps/rows query. */
export const mapRowsQuerySchema = z.object({ mode: mapModeSchema.optional() });
export type MapRowsQuery = z.infer<typeof mapRowsQuerySchema>;

/** GET /api/maps query; the server validates with it. */
export const mapListQuerySchema = z.object({
	/** `nextCursor` of the previous page. */
	cursor: z.string().max(512).optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(MAP_LIST_MAX_LIMIT)
		.default(MAP_LIST_PAGE_SIZE),
	mode: mapModeSchema.optional(),
	/** Words that must all be in a version's BSP name, the title or a creator. */
	q: z.string().trim().max(MAP_SEARCH_MAX).default(""),
	sort: mapSortSchema.default(MAP_DEFAULT_SORT),
});
export type MapListQuery = z.infer<typeof mapListQuerySchema>;

/** PUT /api/maps/:name/rating (requireUser, needs MAP_RATING_MIN_MINUTES). */
export const mapRateBodySchema = z.object({
	stars: z.number().int().min(1).max(5),
});

/** How far ahead staff may schedule the next map update (#427). */
export const MAP_UPDATE_MAX_AHEAD_DAYS = 180;
/** GET /api/maps/next-update: the next map rotation update (at null: none set). */
export const mapNextUpdateSchema = z.object({
	at: z.string().datetime().nullable(),
	note: z.string(),
});
export type MapNextUpdate = z.infer<typeof mapNextUpdateSchema>;
/** PUT /api/servers/admin/maps/next-update (admin): set, or clear with at null. */
export const mapNextUpdateBodySchema = z.object({
	at: z.string().datetime().nullable(),
	note: z.string().trim().max(140).default(""),
});
export type MapNextUpdateBody = z.infer<typeof mapNextUpdateBodySchema>;

/**
 * GET /api/maps/covers: every map's picture (#1458), by lower-case BSP name:
 * the map database's cover, else the library thumbnail. Maps with neither are
 * absent.
 */
export const mapCoversSchema = z.object({
	covers: z.record(z.string(), z.string()),
});
export type MapCovers = z.infer<typeof mapCoversSchema>;
