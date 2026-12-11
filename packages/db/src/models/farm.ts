// Titan Farm (`@hype/contracts/farm-catalog`, apps/server/src/services/farm).
//
// One plot per player holds the drip meter, the crop growing on it and the
// seed bag. Every write to a plot is conditional on its version `v`, inside a
// transaction, so concurrent waters, plants and harvests can not both apply.
// A harvest flips the crop off the plot (one conditional update) and inserts a
// FarmHarvest row unique on the crop's `runId`: a crop pays once.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const cropSchema = new Schema(
	{
		cropId: { required: true, type: String },
		plantedAt: { required: true, type: Date },
		/** One id per planting: the exactly-once key of its harvest. */
		runId: { required: true, type: Schema.Types.ObjectId },
		water: { default: 0, type: Number },
	},
	{ _id: false }
);

const farmPlotSchema = new Schema(
	{
		/** UTC day of the last daily check-in. */
		checkInDay: { default: "", type: String },
		crop: { default: null, type: cropSchema },
		/** Drips stored at `dripsAt` (regen is derived from the time). */
		drips: { default: 0, type: Number },
		dripsAt: { required: true, type: Date },
		/** Found seeds from play time on `findDay`. */
		findCount: { default: 0, type: Number },
		findDay: { default: "", type: String },
		/** Friends watered on `friendDay`. */
		friendCount: { default: 0, type: Number },
		friendDay: { default: "", type: String },
		harvests: { default: 0, type: Number },
		/** Active play seconds not yet rolled for a found seed. */
		playSeconds: { default: 0, type: Number },
		/** Seeds owned, by crop id. */
		seeds: { default: () => ({}), type: Map, of: Number },
		steamId: { required: true, type: String },
		userId: { required: true, type: Schema.Types.ObjectId },
		/** Version: every plot write matches and bumps it. */
		v: { default: 0, type: Number },
	},
	{ collection: "farm_plots", timestamps: true, versionKey: false }
);
farmPlotSchema.index({ userId: 1 }, { unique: true });
farmPlotSchema.index({ steamId: 1 }, { unique: true });

export const FarmPlotModel = defineModel("FarmPlot", farmPlotSchema);
export type FarmPlot = InferSchemaType<typeof farmPlotSchema>;

/** One collected crop (history + the second exactly-once guard). */
const farmHarvestSchema = new Schema(
	{
		cappedCents: { default: 0, type: Number },
		createdAt: { default: Date.now, immutable: true, type: Date },
		creditsCents: { default: 0, type: Number },
		cropId: { required: true, type: String },
		itemId: { default: null, type: Schema.Types.ObjectId },
		runId: { required: true, type: Schema.Types.ObjectId },
		seedBack: { default: false, type: Boolean },
		/** `web` or `game`. */
		source: { required: true, type: String },
		userId: { required: true, type: Schema.Types.ObjectId },
		week: { required: true, type: String },
		xp: { default: 0, type: Number },
	},
	{ collection: "farm_harvests", versionKey: false }
);
farmHarvestSchema.index({ runId: 1 }, { unique: true });
farmHarvestSchema.index({ userId: 1, createdAt: -1, _id: -1 });

export const FarmHarvestModel = defineModel("FarmHarvest", farmHarvestSchema);
export type FarmHarvestRow = InferSchemaType<typeof farmHarvestSchema>;

/** Farm credits paid per player and UTC week (the weekly cap). */
const farmWeekSchema = new Schema(
	{
		paidCents: { default: 0, type: Number },
		userId: { required: true, type: Schema.Types.ObjectId },
		/** Monday of the UTC week, `YYYY-MM-DD`. */
		week: { required: true, type: String },
	},
	{ collection: "farm_weeks", versionKey: false }
);
farmWeekSchema.index({ userId: 1, week: 1 }, { unique: true });

export const FarmWeekModel = defineModel("FarmWeek", farmWeekSchema);

/** One friend watering: once per giver, friend and UTC day. */
const farmFriendWaterSchema = new Schema(
	{
		amount: { required: true, type: Number },
		createdAt: { default: Date.now, immutable: true, type: Date },
		day: { required: true, type: String },
		giverId: { required: true, type: Schema.Types.ObjectId },
		targetId: { required: true, type: Schema.Types.ObjectId },
		thanks: { default: 0, type: Number },
	},
	{ collection: "farm_friend_waters", versionKey: false }
);
farmFriendWaterSchema.index(
	{ giverId: 1, targetId: 1, day: 1 },
	{ unique: true }
);
farmFriendWaterSchema.index({ giverId: 1, day: 1 });

export const FarmFriendWaterModel = defineModel(
	"FarmFriendWater",
	farmFriendWaterSchema
);
