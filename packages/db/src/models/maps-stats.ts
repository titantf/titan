// Work package: maps. Play statistics of the map database: per map and UTC
// day, per player (all time and per day), the heatmap sample, records and
// the per-session playtime cursor. Written by the game events of the maps
// domain (inside their transaction, but for MapDay, which gets the sum of the
// MapPlayDelta rows they leave) and by the maps-rollup job (server_stats
// samples and server_connects, recomputed, never added twice).
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed } = Schema.Types;

export const MAP_HEAT_KINDS = ["kill", "death", "capture"] as const;
export const MAP_RECORD_KINDS = [
	"fastest-round",
	"longest-round",
	"most-kills-life",
] as const;

/** Player-days are kept this long (top players 30 days, daily uniques 90 days). */
export const MAP_PLAYER_DAY_RETENTION_DAYS = 100;

/* -------------------------------------------------------------------------- */
/* MapDay: one map on one UTC day.                                            */
/* -------------------------------------------------------------------------- */
const mapDaySchema = new Schema(
	{
		assists: { default: 0, type: Number },
		captures: { default: 0, type: Number },
		/** Per class name: { seconds, kills, deaths } (tracked events). No default (see wins). */
		classes: { type: Mixed },
		/** UTC day "YYYY-MM-DD". */
		day: { required: true, type: String },
		deaths: { default: 0, type: Number },
		/** Human player-seconds per UTC hour (server_stats samples; 24 values). */
		hourSeconds: { default: undefined, type: [Number] },
		kills: { default: 0, type: Number },
		mapName: { required: true, type: String },
		/** Most humans at once: server_stats samples and round ends. */
		peakPlayers: { default: 0, type: Number },
		rounds: { default: 0, type: Number },
		/** Sum of round lengths (seconds). */
		roundSeconds: { default: 0, type: Number },
		/** Human player-seconds estimated from server_stats samples (recomputed). */
		sampleSeconds: { default: 0, type: Number },
		/** server_connects rows with this map (recomputed). */
		sessions: { default: 0, type: Number },
		/** Player-seconds on RED/BLU from `maps.playtime` (official servers). */
		trackedSeconds: { default: 0, type: Number },
		/** MapPlayerDay rows of the day (recomputed by the rollup). */
		uniquePlayers: { default: 0, type: Number },
		/** Rounds that ended without a known length: not in the mean round. */
		untimedRounds: { default: 0, type: Number },
		// Nested paths, not a subdocument: an upsert's `$inc: { "wins.red": 1 }`
		// must not meet a `$setOnInsert` of the whole object.
		wins: {
			blu: { default: 0, type: Number },
			red: { default: 0, type: Number },
			stalemate: { default: 0, type: Number },
		},
	},
	{ collection: "map_days", versionKey: false }
);
mapDaySchema.index({ mapName: 1, day: 1 }, { unique: true });
mapDaySchema.index({ day: 1 });
// The days the first servers recorded play on, which are few: all-time play is
// summed from this index alone (services/maps/play-totals.ts, #2599).
mapDaySchema.index(
	{ sampleSeconds: 1, mapName: 1, day: 1 },
	{ partialFilterExpression: { sampleSeconds: { $gt: 0 } } }
);

export const MapDayModel = defineModel("MapDay", mapDaySchema);
export type MapDay = InferSchemaType<typeof mapDaySchema>;

/* -------------------------------------------------------------------------- */
/* MapPlayDelta: what one game event adds to its map and day, not added yet.  */
/* -------------------------------------------------------------------------- */
// A row lives for seconds: services/maps/play-fold.ts adds it to MapDay and
// MapEntry and deletes it (#4612). Read in `_id` order, so it needs no index.
const mapPlayDeltaSchema = new Schema(
	{
		/** MapDay counters by path ("classes.scout.seconds") and what to add. */
		add: {
			default: [],
			type: [
				new Schema(
					{
						delta: { required: true, type: Number },
						key: { required: true, type: String },
					},
					{ _id: false }
				),
			],
		},
		/** When it was played: says the day, and when the map was last played. */
		at: { required: true, type: Date },
		mapName: { required: true, type: String },
		/** Humans at a round end. */
		peakPlayers: { default: 0, type: Number },
	},
	{ collection: "map_play_deltas", versionKey: false }
);

export const MapPlayDeltaModel = defineModel(
	"MapPlayDelta",
	mapPlayDeltaSchema
);
export type MapPlayDelta = InferSchemaType<typeof mapPlayDeltaSchema>;

/* -------------------------------------------------------------------------- */
/* MapPlayerStat: one player on one map, all time.                            */
/* -------------------------------------------------------------------------- */
const playerCounters = {
	assists: { default: 0, type: Number },
	deaths: { default: 0, type: Number },
	kills: { default: 0, type: Number },
	rounds: { default: 0, type: Number },
	/** Tracked RED/BLU seconds from official servers (the rating rule reads it). */
	seconds: { default: 0, type: Number },
	wins: { default: 0, type: Number },
};

const mapPlayerStatSchema = new Schema(
	{
		...playerCounters,
		bestLife: { default: 0, type: Number },
		/** No default: `$min` must see a missing field, not null (null sorts first). */
		firstPlayedAt: { type: Date },
		lastPlayedAt: { type: Date },
		mapName: { required: true, type: String },
		steamId: { required: true, type: String },
	},
	{ collection: "map_player_stats", versionKey: false }
);
mapPlayerStatSchema.index({ mapName: 1, steamId: 1 }, { unique: true });
mapPlayerStatSchema.index({ steamId: 1, lastPlayedAt: -1 });

export const MapPlayerStatModel = defineModel(
	"MapPlayerStat",
	mapPlayerStatSchema
);
export type MapPlayerStat = InferSchemaType<typeof mapPlayerStatSchema>;

/* -------------------------------------------------------------------------- */
/* MapPlayerDay: one player on one map on one UTC day (kept 100 days).        */
/* -------------------------------------------------------------------------- */
const mapPlayerDaySchema = new Schema(
	{
		...playerCounters,
		day: { required: true, type: String },
		/** TTL anchor: the day's UTC midnight. */
		dayAt: { required: true, type: Date },
		mapName: { required: true, type: String },
		steamId: { required: true, type: String },
	},
	{ collection: "map_player_days", versionKey: false }
);
mapPlayerDaySchema.index({ mapName: 1, day: 1, steamId: 1 }, { unique: true });
mapPlayerDaySchema.index(
	{ dayAt: 1 },
	{ expireAfterSeconds: MAP_PLAYER_DAY_RETENTION_DAYS * 86_400 }
);

export const MapPlayerDayModel = defineModel(
	"MapPlayerDay",
	mapPlayerDaySchema
);
export type MapPlayerDay = InferSchemaType<typeof mapPlayerDaySchema>;

/* -------------------------------------------------------------------------- */
/* Heatmap sample: reservoir of MAP_HEAT_POINTS_PER_MONTH slots per month.    */
/* -------------------------------------------------------------------------- */
const mapHeatMonthSchema = new Schema(
	{
		mapName: { required: true, type: String },
		/** "YYYY-MM" (UTC). */
		month: { required: true, type: String },
		/** Events offered to the sample this month. */
		seen: { default: 0, type: Number },
	},
	{ collection: "map_heat_months", versionKey: false }
);
mapHeatMonthSchema.index({ mapName: 1, month: 1 }, { unique: true });

export const MapHeatMonthModel = defineModel(
	"MapHeatMonth",
	mapHeatMonthSchema
);
export type MapHeatMonth = InferSchemaType<typeof mapHeatMonthSchema>;

const mapHeatPointSchema = new Schema(
	{
		at: { required: true, type: Date },
		kind: { enum: MAP_HEAT_KINDS, required: true, type: String },
		mapName: { required: true, type: String },
		month: { required: true, type: String },
		/** Reservoir slot 0..MAP_HEAT_POINTS_PER_MONTH-1. */
		slot: { required: true, type: Number },
		/** TF2 team index: 2 RED, 3 BLU. */
		team: { required: true, type: Number },
		x: { required: true, type: Number },
		y: { required: true, type: Number },
	},
	{ collection: "map_heat_points", versionKey: false }
);
mapHeatPointSchema.index({ mapName: 1, month: 1, slot: 1 }, { unique: true });

export const MapHeatPointModel = defineModel(
	"MapHeatPoint",
	mapHeatPointSchema
);
export type MapHeatPoint = InferSchemaType<typeof mapHeatPointSchema>;

/* -------------------------------------------------------------------------- */
/* MapRecord: best value of a record kind on a map.                           */
/* -------------------------------------------------------------------------- */
const mapRecordSchema = new Schema(
	{
		at: { required: true, type: Date },
		kind: { enum: MAP_RECORD_KINDS, required: true, type: String },
		mapName: { required: true, type: String },
		/** Null for team records (round times). */
		steamId: { default: null, type: String },
		value: { required: true, type: Number },
	},
	{ collection: "map_records", versionKey: false }
);
mapRecordSchema.index({ mapName: 1, kind: 1 }, { unique: true });

export const MapRecordModel = defineModel("MapRecord", mapRecordSchema);
export type MapRecord = InferSchemaType<typeof mapRecordSchema>;

/* -------------------------------------------------------------------------- */
/* MapPlayCursor: how far a game session's playtime has been credited.        */
/* -------------------------------------------------------------------------- */
const mapPlayCursorSchema = new Schema(
	{
		creditedTo: { required: true, type: Date },
		/** TTL: sessions are long over by then. */
		expiresAt: { required: true, type: Date },
		/** `<installId>:<seq of session.start>`. */
		sessionId: { required: true, type: String },
	},
	{ collection: "map_play_cursors", versionKey: false }
);
mapPlayCursorSchema.index({ sessionId: 1 }, { unique: true });
mapPlayCursorSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const MapPlayCursorModel = defineModel(
	"MapPlayCursor",
	mapPlayCursorSchema
);
export type MapPlayCursor = InferSchemaType<typeof mapPlayCursorSchema>;
