// Game domain models: presentation-gamemodes — owned by the presentation-gamemodes game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// - `GameCosmetics`: the cosmetics that are not on `Profile` (§11.3): skins per
//   class, body colour, respawn effect and Titan+ lost trails (legacy `user`
//   columns skin_*, body_r/g/b, respawn, lost_*). `updatedAt` is the per-key
//   last-write map (`skins.scout`, `bodyColor`, `respawnEffect`,
//   `lostTrails.lFoot`, …) used for last-write-wins between the game and the
//   website (§9.3 item 9).
// - `GameSeasonalDaily`: boss rewards per player and UTC day (plausibility cap
//   of `seasonal.boss.defeated`).
//
// Dodgeball ratings live on `Profile.stats` (legacy sr_dodgeball_s2 /
// sh_dodgeball_s2 / speed_db_s2, already imported there) and Novus MvM rows in
// the stats package's `Novus*` models.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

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
		lFoot: { default: "", type: String },
		lHand: { default: "", type: String },
		rFoot: { default: "", type: String },
		rHand: { default: "", type: String },
		special: { default: "", type: String },
	},
	{ _id: false }
);

const gameCosmeticsSchema = new Schema(
	{
		bodyColor: { default: () => ({}), type: bodyColorSchema },
		lostTrails: { default: () => ({}), type: lostTrailsSchema },
		respawnEffect: { default: "", type: String },
		skins: { default: () => ({}), type: skinsSchema },
		steamId: { required: true, type: String, unique: true },
		/** Last write per key (`skins.<class>`, `bodyColor`, `respawnEffect`, `lostTrails.<point>`). */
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
