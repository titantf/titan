// Work package: maps (map database, /api/maps, docs/game/api/maps.md).
//
// One record per map (BSP name), its pictures and capture runs, and the
// player ratings. Play statistics live in ./maps-stats.ts. Shapes served to
// the web: @hype/contracts/maps and maps-admin.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/** `scraped`: a Workshop or TF2 Wiki picture (map stills backfill, #969). */
export const MAP_SHOT_KINDS = [
	"spectator",
	"overview",
	"upload",
	"scraped",
	"menu",
] as const;
export const MAP_SHOT_STATES = ["pending", "approved", "hidden"] as const;
export const MAP_CAPTURE_STATES = [
	"never",
	"queued",
	"running",
	"done",
	"failed",
] as const;
export const MAP_CAMERA_SOURCES = ["devshot", "observer", "fallback"] as const;
export const MAP_OVERVIEW_SOURCES = ["map-file", "rig"] as const;
export const MAP_PROMPTS = ["ask", "later", "never"] as const;
export const MAP_RATING_SOURCES = ["web", "game"] as const;

const staffRef = new Schema(
	{
		name: { default: "", type: String },
		profileId: { ref: "Profile", type: ObjectId },
	},
	{ _id: false }
);

/* -------------------------------------------------------------------------- */
/* MapEntry: one map of the database (key: BSP name).                         */
/* -------------------------------------------------------------------------- */
const mapEntrySchema = new Schema(
	{
		/** First time the map was added (new_maps) or seen on a server. */
		addedAt: { default: null, type: Date },
		/** Last capture run (denormalised from MapCaptureRun for the admin list). */
		capture: {
			default: () => ({}),
			type: new Schema(
				{
					bspCrc: { default: null, type: String },
					cameraSource: {
						default: null,
						enum: [...MAP_CAMERA_SOURCES, null],
						type: String,
					},
					camerasFound: { default: 0, type: Number },
					/** BSP CRC32 the servers run now (`maps.loaded`). */
					currentBspCrc: { default: null, type: String },
					error: { default: null, type: String },
					lastRunAt: { default: null, type: Date },
					overviewSource: {
						default: null,
						enum: [...MAP_OVERVIEW_SOURCES, null],
						type: String,
					},
					status: { default: "never", enum: MAP_CAPTURE_STATES, type: String },
				},
				{ _id: false }
			),
		},
		/** Approved shot used as the cover; null = the first approved one. */
		coverId: { default: null, ref: "MapShot", type: ObjectId },
		creators: {
			default: [],
			type: [
				new Schema(
					{
						name: { required: true, type: String },
						steamId: { default: null, type: String },
					},
					{ _id: false }
				),
			],
		},
		description: { default: null, type: String },
		/** Play numbers of the last 30 days, refreshed by the maps-rollup job (list sorting). */
		last30: {
			default: () => ({}),
			type: new Schema(
				{
					peakPlayers: { default: 0, type: Number },
					secondsPlayed: { default: 0, type: Number },
					uniquePlayers: { default: 0, type: Number },
				},
				{ _id: false }
			),
		},
		lastPlayedAt: { default: null, type: Date },
		modeOverride: { default: null, type: String },
		/** BSP name, e.g. "cp_badlands". */
		name: { maxlength: 128, required: true, trim: true, type: String },
		/** Where the overview picture sits in the world (heatmap placement). */
		overview: {
			default: null,
			type: new Schema(
				{
					posX: { required: true, type: Number },
					posY: { required: true, type: Number },
					rotate: { default: false, type: Boolean },
					scale: { required: true, type: Number },
					shotId: { ref: "MapShot", required: true, type: ObjectId },
				},
				{ _id: false }
			),
		},
		/** Rating totals, kept in the rating's transaction. */
		rating: {
			default: () => ({}),
			type: new Schema(
				{
					count: { default: 0, min: 0, type: Number },
					/** Count of 1..5 star ratings, in that order. */
					distribution: { default: () => [0, 0, 0, 0, 0], type: [Number] },
					sum: { default: 0, min: 0, type: Number },
				},
				{ _id: false }
			),
		},
		titleOverride: { default: null, type: String },
		updatedBy: { default: null, type: staffRef },
		workshopId: { default: null, type: String },
	},
	{ collection: "maps", timestamps: true }
);
mapEntrySchema.index({ name: 1 }, { unique: true });

export const MapEntryModel = defineModel("MapEntry", mapEntrySchema);
export type MapEntry = InferSchemaType<typeof mapEntrySchema>;

/* -------------------------------------------------------------------------- */
/* MapShot: one picture of a map (capture rig, overview, upload or scraped).  */
/* -------------------------------------------------------------------------- */
const mapShotSchema = new Schema(
	{
		/** BSP CRC32 of the version shot; null for uploads. */
		bspCrc: { default: null, type: String },
		/** Camera `targetname` or the upload caption. */
		camera: { default: null, type: String },
		height: { required: true, type: Number },
		kind: { enum: MAP_SHOT_KINDS, required: true, type: String },
		mapName: { required: true, type: String },
		/** Object key in the media bucket (`maps/<map>/<crc>/<file>.webp`). */
		objectKey: { required: true, type: String },
		/** `scraped` only: the page the picture came from (credit link). */
		sourceUrl: { default: null, type: String },
		/**
		 * `scraped` only: the source version it was made from (Workshop item and
		 * update time, or Wiki file and hash); a new version is fetched again.
		 */
		sourceVersion: { default: null, type: String },
		status: { default: "pending", enum: MAP_SHOT_STATES, type: String },
		takenAt: { required: true, type: Date },
		/** Average colour `#rrggbb`. */
		tint: { default: null, type: String },
		uploadedBy: { default: null, type: staffRef },
		/** Public URL once approved (empty while pending). */
		url: { default: "", type: String },
		width: { required: true, type: Number },
	},
	{ collection: "map_shots", timestamps: true }
);
mapShotSchema.index({ mapName: 1, status: 1, takenAt: -1 });
mapShotSchema.index({ objectKey: 1 }, { unique: true });

export const MapShotModel = defineModel("MapShot", mapShotSchema);
export type MapShot = InferSchemaType<typeof mapShotSchema>;

/* -------------------------------------------------------------------------- */
/* MapCaptureRun: one run of the capture rig for a map.                       */
/* -------------------------------------------------------------------------- */
const mapCaptureRunSchema = new Schema(
	{
		/** True while queued or running: at most one active run per map (unique). */
		active: { default: true, type: Boolean },
		bspCrc: { default: null, type: String },
		cameraSource: {
			default: null,
			enum: [...MAP_CAMERA_SOURCES, null],
			type: String,
		},
		camerasFound: { default: 0, type: Number },
		error: { default: null, type: String },
		finishedAt: { default: null, type: Date },
		mapName: { required: true, type: String },
		overviewSource: {
			default: null,
			enum: [...MAP_OVERVIEW_SOURCES, null],
			type: String,
		},
		requestedBy: { default: null, type: staffRef },
		startedAt: { default: null, type: Date },
		status: {
			default: "queued",
			enum: MAP_CAPTURE_STATES.filter((s) => s !== "never"),
			type: String,
		},
	},
	{ collection: "map_capture_runs", timestamps: true }
);
mapCaptureRunSchema.index(
	{ mapName: 1 },
	{ partialFilterExpression: { active: true }, unique: true }
);
mapCaptureRunSchema.index({ mapName: 1, createdAt: -1 });
mapCaptureRunSchema.index({ status: 1, createdAt: 1 });

export const MapCaptureRunModel = defineModel(
	"MapCaptureRun",
	mapCaptureRunSchema
);
export type MapCaptureRun = InferSchemaType<typeof mapCaptureRunSchema>;

/* -------------------------------------------------------------------------- */
/* MapRating: one player's stars and menu choice for one map.                 */
/* -------------------------------------------------------------------------- */
const mapRatingSchema = new Schema(
	{
		mapName: { required: true, type: String },
		/** In-game menu choice; `later` asks again next visit, `never` stops the menu. */
		prompt: { default: "ask", enum: MAP_PROMPTS, type: String },
		/** occurredAt of the newest prompt choice (newest wins). */
		promptAt: { default: null, type: Date },
		ratedAt: { default: null, type: Date },
		source: {
			default: null,
			enum: [...MAP_RATING_SOURCES, null],
			type: String,
		},
		/** 1..5, null while the player only answered the menu. */
		stars: { default: null, max: 5, min: 1, type: Number },
		steamId: { required: true, type: String },
		userId: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "map_ratings", timestamps: true }
);
mapRatingSchema.index({ mapName: 1, steamId: 1 }, { unique: true });
mapRatingSchema.index({ steamId: 1 });

export const MapRatingModel = defineModel("MapRating", mapRatingSchema);
export type MapRating = InferSchemaType<typeof mapRatingSchema>;

/* -------------------------------------------------------------------------- */
/* MapFeedback: one `!feedback` message of a player about a map (#421).       */
/* -------------------------------------------------------------------------- */
const mapFeedbackSchema = new Schema(
	{
		at: { required: true, type: Date },
		mapName: { required: true, type: String },
		/** Name of the server it was sent from. */
		server: { default: "", type: String },
		steamId: { required: true, type: String },
		text: { required: true, type: String },
		userId: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "map_feedback" }
);
mapFeedbackSchema.index({ mapName: 1, at: -1, _id: -1 });
mapFeedbackSchema.index({ steamId: 1, at: -1 });

export const MapFeedbackModel = defineModel("MapFeedback", mapFeedbackSchema);
export type MapFeedback = InferSchemaType<typeof mapFeedbackSchema>;
