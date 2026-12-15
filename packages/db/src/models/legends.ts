// Defeat the 7 Legends (the Return of the Legends season event).
//
// - LegendHunt: one per season, the launch and the season end (the hunt ends
//   with the season), and when the crest and the season end were settled.
// - LegendBoss: one per season and slot (1-7). The roster is data loaded by an
//   admin, so no player is named in code. `damage` is the pool taken so far
//   (folded, 0..maxHealth); the boss is beaten when it reaches `maxHealth`.
// - LegendDamage: one per boss and player, the player's own damage (`$inc`ed
//   in the game event transaction), behind the top 10 and the banner.
// - LegendDelta: pending pool changes, inserted by game events (inserts never
//   conflict) and folded into the boss after commit, like the community week
//   (apps/server/src/services/legends/fold.ts). A heal is a negative delta
//   with no player.
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

const legendHuntSchema = new Schema(
	{
		/** Every legend was beaten and the crest banners went out. */
		crestPaidAt: { type: Date },
		/** End of the season (exclusive): legends still up then got away. */
		endsAt: { required: true, type: Date },
		launchAt: { required: true, type: Date },
		season: { min: 1, required: true, type: Number },
		/** The season ended and the legends' own banners went out. */
		settledAt: { type: Date },
	},
	{ collection: "legends_hunts", timestamps: true }
);
legendHuntSchema.index({ season: 1 }, { unique: true });

export const LegendHuntModel = defineModel("LegendHunt", legendHuntSchema);
export type LegendHunt = InferSchemaType<typeof legendHuntSchema>;

/** A weapon or cosmetic: plain name, and its TF2 item index for the plugin. */
const legendItemSchema = new Schema(
	{
		defindex: { default: null, type: Number },
		name: { required: true, type: String },
	},
	{ _id: false }
);

const legendFinalBlowSchema = new Schema(
	{
		steamId: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
	},
	{ _id: false }
);

const legendBossSchema = new Schema(
	{
		art: { default: null, type: String },
		/** When this boss's banner went out to everyone who hit it. */
		bannersPaidAt: { type: Date },
		beatenAt: { default: null, type: Date },
		/** Main class, or null while it is not known (the plugin skips it). */
		className: { default: null, type: String },
		cosmetics: { default: [], type: [legendItemSchema] },
		/** Pool taken so far, 0..maxHealth (folded from LegendDelta). */
		damage: { default: 0, min: 0, type: Number },
		finalBlow: { default: null, type: legendFinalBlowSchema },
		hunt: { ref: "LegendHunt", required: true, type: ObjectId },
		maxHealth: { min: 1, required: true, type: Number },
		name: { required: true, type: String },
		power: { default: "none", type: String },
		powerText: { default: "", type: String },
		robotHealth: { min: 1, required: true, type: Number },
		season: { min: 1, required: true, type: Number },
		slot: { max: 7, min: 1, required: true, type: Number },
		/** The legend's player (their own banner at the season end). */
		steamId: { required: true, type: String },
		team: { enum: ["red", "blu"], required: true, type: String },
		wakesAt: { required: true, type: Date },
		weapons: { default: [], type: [legendItemSchema] },
	},
	{ collection: "legends_bosses", timestamps: true }
);
legendBossSchema.index({ season: 1, slot: 1 }, { unique: true });
legendBossSchema.index({ steamId: 1 });

export const LegendBossModel = defineModel("LegendBoss", legendBossSchema);
export type LegendBoss = InferSchemaType<typeof legendBossSchema>;

const legendDamageSchema = new Schema(
	{
		bossId: { ref: "LegendBoss", required: true, type: ObjectId },
		damage: { default: 0, min: 0, type: Number },
		steamId: { required: true, type: String },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "legends_damage", timestamps: true }
);
legendDamageSchema.index({ bossId: 1, userId: 1 }, { unique: true });
// The top 10 of a boss.
legendDamageSchema.index({ bossId: 1, damage: -1 });
legendDamageSchema.index({ userId: 1 });
legendDamageSchema.index({ steamId: 1 });

export const LegendDamageModel = defineModel(
	"LegendDamage",
	legendDamageSchema
);
export type LegendDamage = InferSchemaType<typeof legendDamageSchema>;

const legendDeltaSchema = new Schema(
	{
		bossId: { ref: "LegendBoss", required: true, type: ObjectId },
		/** Pool change: damage is positive, a heal negative. */
		delta: { required: true, type: Number },
		/** Who dealt it (null for a heal or a kill without a killer). */
		steamId: { default: null, type: String },
		userId: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "legends_deltas", timestamps: false }
);
legendDeltaSchema.index({ bossId: 1, _id: 1 });

export const LegendDeltaModel = defineModel("LegendDelta", legendDeltaSchema);
