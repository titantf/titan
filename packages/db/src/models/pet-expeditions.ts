import { PET_GENDERS } from "@hype/contracts/pets/gender";
import { isPetGenes } from "@hype/contracts/pets/genes";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

// A pet as it was when it left, for the page and the travel log. The pet itself
// is held in the bank until the trip is over (item-gateway-trip).
const travellerSchema = new Schema(
	{
		gender: { enum: [...PET_GENDERS], required: true, type: String },
		generation: { min: 1, required: true, type: Number },
		genes: { required: true, type: Mixed, validate: isPetGenes },
		name: { default: "", type: String },
		petId: { ref: "InventoryItem", required: true, type: ObjectId },
		serial: { required: true, type: Number },
		species: { min: 1, required: true, type: Number },
		unusual: { type: Number },
	},
	{ _id: false }
);

const rewardSchema = new Schema(
	{
		credits: { min: 0, required: true, type: Number },
		// A key of PET_EGG_KEYS; null when they found none.
		egg: { default: null, type: String },
		// Keys of PET_FOODS, one for each piece.
		foods: { default: [], type: [String] },
		xp: { min: 0, required: true, type: Number },
	},
	{ _id: false }
);

// One trip of a player's pets to a map (#3612). Its result is worked out when
// they leave and paid once: `away` until its owner collects it (`back`) or calls
// the pets home early (`called`), which pays nothing.
const petExpeditionSchema = new Schema(
	{
		chancePct: { required: true, type: Number },
		collectedAt: { type: Date },
		// When they would be back if nobody played (#6995). A day's one egg goes by
		// this, so playing never moves a trip to another day's egg. Trips from
		// before it have only `returnsAt`.
		dueAt: { type: Date },
		hours: { required: true, type: Number },
		leftAt: { required: true, type: Date },
		log: { default: [], type: [String] },
		// When the player was told that the pets are back.
		noticeAt: { default: null, type: Date },
		pets: { required: true, type: [travellerSchema] },
		place: { required: true, type: String },
		// The minute of play that was counted last: each one counts once.
		playedAt: { default: null, type: Date },
		// Minutes its owner played on the map, each one off the trip.
		playedMinutes: { default: 0, min: 0, type: Number },
		returnsAt: { required: true, type: Date },
		rewards: { required: true, type: rewardSchema },
		// 0 or 1: a player has two trips at most.
		slot: { required: true, type: Number },
		state: {
			default: "away",
			enum: ["away", "back", "called"],
			required: true,
			type: String,
		},
		steamId: { required: true, type: String },
		success: { required: true, type: Boolean },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "pet_expeditions" }
);

petExpeditionSchema.index(
	{ userId: 1, slot: 1 },
	{ partialFilterExpression: { state: "away" }, unique: true }
);
petExpeditionSchema.index({ state: 1, returnsAt: 1 });
petExpeditionSchema.index({ userId: 1, leftAt: -1 });

export type PetExpedition = InferSchemaType<typeof petExpeditionSchema>;
export const PetExpeditionModel = defineModel(
	"PetExpedition",
	petExpeditionSchema
);
