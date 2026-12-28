// Game domain models: presentation-gamemodes — owned by the presentation-gamemodes game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// - `GameCosmetics`: the cosmetics that are not on `Profile` (§11.3): skins per
//   class, body colour, respawn effect, the look of the pet and lost trails with their saved presets (legacy `user`
//   columns skin_*, body_r/g/b, respawn, lost_*). `updatedAt` is the per-key
//   last-write map (`skins.scout`, `bodyColor`, `respawnEffect`,
//   `lostTrails.lFoot`, …) used for last-write-wins between the game and the
//   website (§9.3 item 9).
// - `GameSeasonalDaily`: boss rewards per player and UTC day (plausibility cap
//   of `seasonal.boss.defeated`).
// - `GameEventNuke`: who got the free Nuke of which armageddon event (#392).
// - `GameDeathrunRun`: every finished Deathrun run; `GameDeathrunBest`: the best
//   one per player, map, weapon group and kind of run; `GameDeathrunArea`: the
//   start and finish staff gave a map (#4164).
//
// Dodgeball ratings live on `Profile.stats` (legacy sr_dodgeball_s2 /
// sh_dodgeball_s2 / speed_db_s2, already imported there) and Novus MvM rows in
// the stats package's `Novus*` models.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const skinsSchema = new Schema(
	{
		demoman: { default: "", type: String },
		engineer: { default: "", type: String },
		heavy: { default: "", type: String },
		medic: { default: "", type: String },
		pyro: { default: "", type: String },
		scout: { default: "", type: String },
		sniper: { default: "", type: String },
		soldier: { default: "", type: String },
		spy: { default: "", type: String },
	},
	{ _id: false }
);

const bodyColorSchema = new Schema(
	{
		b: { default: 255, max: 255, min: 0, type: Number },
		g: { default: 255, max: 255, min: 0, type: Number },
		r: { default: 255, max: 255, min: 0, type: Number },
	},
	{ _id: false }
);

const lostTrailsSchema = new Schema(
	{
		back: { default: "", type: String },
		head: { default: "", type: String },
		lFoot: { default: "", type: String },
		lHand: { default: "", type: String },
		rFoot: { default: "", type: String },
		rHand: { default: "", type: String },
		special: { default: "", type: String },
	},
	{ _id: false }
);

/** One saved setup of the lost trails (#374); at most LOST_PRESETS_MAX per player. */
const lostPresetSchema = new Schema(
	{
		name: { required: true, type: String },
		/** When the player saved it: a late older event does not replace it. */
		savedAt: { required: true, type: Date },
		trails: { default: () => ({}), type: lostTrailsSchema },
	},
	{ _id: false }
);

const gameCosmeticsSchema = new Schema(
	{
		bodyColor: { default: () => ({}), type: bodyColorSchema },
		lostPresets: { default: [], type: [lostPresetSchema] },
		lostTrails: { default: () => ({}), type: lostTrailsSchema },
		/** Player skin the worn pet is shown as (#366): its model, "" for the pet's own look. */
		petLook: { default: "", type: String },
		respawnEffect: { default: "", type: String },
		skins: { default: () => ({}), type: skinsSchema },
		steamId: { required: true, type: String, unique: true },
		/** Last write per key (`skins.<class>`, `bodyColor`, `petLook`, `respawnEffect`, `lostTrails.<point>`). */
		updatedAt: { default: () => new Map(), of: Date, type: Map },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{
		collection: "game_cosmetics",
		timestamps: { createdAt: true, updatedAt: false },
	}
);

export const GameCosmeticsModel = defineModel(
	"GameCosmetics",
	gameCosmeticsSchema
);
export type GameCosmetics = InferSchemaType<typeof gameCosmeticsSchema>;

const gameSeasonalDailySchema = new Schema(
	{
		/** Boss rewards granted on this UTC day. */
		bossRewards: { default: 0, min: 0, type: Number },
		/** UTC day `YYYY-MM-DD` of `receivedAt`. */
		day: { required: true, type: String },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "game_seasonal_daily", timestamps: true }
);
gameSeasonalDailySchema.index({ day: 1, steamId: 1 }, { unique: true });
// Rows are only needed for the current day's cap.
gameSeasonalDailySchema.index(
	{ createdAt: 1 },
	{ expireAfterSeconds: 3 * 86_400 }
);

export const GameSeasonalDailyModel = defineModel(
	"GameSeasonalDaily",
	gameSeasonalDailySchema
);
export type GameSeasonalDaily = InferSchemaType<typeof gameSeasonalDailySchema>;

const gameEventNukeSchema = new Schema(
	{
		/** The website event. Each date of a repeating event is an event of its own. */
		eventId: { ref: "Event", required: true, type: ObjectId },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{
		collection: "game_event_nukes",
		timestamps: { createdAt: true, updatedAt: false },
	}
);
// One per event and player. The rows stay: an event can be moved or made longer.
gameEventNukeSchema.index({ eventId: 1, steamId: 1 }, { unique: true });

export const GameEventNukeModel = defineModel(
	"GameEventNuke",
	gameEventNukeSchema
);
export type GameEventNuke = InferSchemaType<typeof gameEventNukeSchema>;

/** Which Deathrun times are compared with each other, and one of them. */
const deathrunTime = {
	/** When they reached the finish. */
	finishedAt: { required: true, type: Date },
	/** A free run, or a round without a player as Death. */
	free: { required: true, type: Boolean },
	group: { enum: ["normal", "x10", "x1000"], required: true, type: String },
	/** The map's bare name, lower case. */
	map: { required: true, type: String },
	ms: { min: 1, required: true, type: Number },
	serverId: { ref: "GameServer", required: true, type: ObjectId },
	steamId: { required: true, type: String },
	userId: { ref: "User", required: true, type: ObjectId },
};

const gameDeathrunRunSchema = new Schema(deathrunTime, {
	collection: "game_deathrun_runs",
	timestamps: { createdAt: true, updatedAt: false },
});
gameDeathrunRunSchema.index({ map: 1, group: 1, free: 1, ms: 1 });
gameDeathrunRunSchema.index({ steamId: 1, finishedAt: -1 });

export const GameDeathrunRunModel = defineModel(
	"GameDeathrunRun",
	gameDeathrunRunSchema
);
export type GameDeathrunRun = InferSchemaType<typeof gameDeathrunRunSchema>;

const gameDeathrunBestSchema = new Schema(
	{
		...deathrunTime,
		/** Finished runs like it, the slower ones too. */
		finishes: { default: 0, min: 0, type: Number },
	},
	{ collection: "game_deathrun_bests", timestamps: true }
);
gameDeathrunBestSchema.index(
	{ map: 1, group: 1, free: 1, steamId: 1 },
	{ unique: true }
);
gameDeathrunBestSchema.index({
	map: 1,
	group: 1,
	free: 1,
	ms: 1,
	finishedAt: 1,
});
gameDeathrunBestSchema.index({ finishedAt: -1 });
gameDeathrunBestSchema.index({ steamId: 1, finishedAt: -1 });

export const GameDeathrunBestModel = defineModel(
	"GameDeathrunBest",
	gameDeathrunBestSchema
);
export type GameDeathrunBest = InferSchemaType<typeof gameDeathrunBestSchema>;

const gameDeathrunAreaSchema = new Schema(
	{
		/** Lowest corner, then the highest: x y z x y z. Absent: the one in code. */
		finish: { default: undefined, type: [Number] },
		map: { required: true, type: String, unique: true },
		setBy: { ref: "User", required: true, type: ObjectId },
		start: { default: undefined, type: [Number] },
	},
	{ collection: "game_deathrun_areas", timestamps: true }
);

export const GameDeathrunAreaModel = defineModel(
	"GameDeathrunArea",
	gameDeathrunAreaSchema
);
export type GameDeathrunArea = InferSchemaType<typeof gameDeathrunAreaSchema>;
