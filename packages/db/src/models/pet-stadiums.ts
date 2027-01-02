import { PET_GENDERS } from "@hype/contracts/pets/gender";
import { isPetGenes } from "@hype/contracts/pets/genes";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { Mixed, ObjectId } = Schema.Types;

const wholeNumber = { min: 0, required: true, type: Number } as const;

// A pet in a stadium as it was when it went in. The pet itself is held in the
// bank until it comes home (item-gateway-trip).
const defenderSchema = new Schema(
	{
		food: wholeNumber,
		// The moment it had that food.
		foodAt: { required: true, type: Date },
		gender: { enum: [...PET_GENDERS], required: true, type: String },
		generation: { min: 1, required: true, type: Number },
		genes: { required: true, type: Mixed, validate: isPetGenes },
		// When it goes home by itself: no food left, or the longest stay.
		homeAt: { required: true, type: Date },
		name: { default: "", type: String },
		// Full hours that are paid.
		paidHours: { ...wholeNumber, default: 0 },
		petId: { ref: "InventoryItem", required: true, type: ObjectId },
		placedAt: { required: true, type: Date },
		serial: { required: true, type: Number },
		species: { min: 1, required: true, type: Number },
		// What it fights with when it is full.
		stats: {
			attack: wholeNumber,
			defence: wholeNumber,
			health: wholeNumber,
		},
		unusual: { type: Number },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ _id: false }
);

// The stadium of a map (#3613), made the first time somebody goes for it. Every
// change starts with an update of `rev`, so two at once go one after the other.
const petStadiumSchema = new Schema(
	{
		// The next moment a pet earns something or goes home.
		dueAt: { default: null, type: Date },
		heldSince: { default: null, type: Date },
		// "guild:<id>" or "user:<id>"; null: nobody.
		holder: { default: null, type: String },
		// Who lost it and cannot come back until then, the last one at the end.
		losers: {
			default: [],
			type: [
				new Schema(
					{
						holder: { required: true, type: String },
						until: { required: true, type: Date },
					},
					{ _id: false }
				),
			],
		},
		// The map without its version, as splitMapVersion gives it.
		map: { required: true, type: String },
		pets: { default: [], type: [defenderSchema] },
		// Play of its holder on the map that fed nobody yet: seconds, and up to when
		// (ms) play is counted.
		play: {
			seconds: { default: 0, min: 0, type: Number },
			until: { default: 0, min: 0, type: Number },
		},
		protectedUntil: { default: null, type: Date },
		rev: { default: 0, required: true, type: Number },
		// 0 up to the most stadiums of its holder.
		slot: { default: null, type: Number },
	},
	{ collection: "pet_stadiums" }
);

petStadiumSchema.index({ map: 1 }, { unique: true });
petStadiumSchema.index(
	{ holder: 1, slot: 1 },
	{ partialFilterExpression: { holder: { $type: "string" } }, unique: true }
);
petStadiumSchema.index(
	{ dueAt: 1 },
	{ partialFilterExpression: { dueAt: { $type: "date" } } }
);
petStadiumSchema.index({ "pets.userId": 1 });

// The time one holder had a stadium, for its history and the guild ranking.
const petStadiumReignSchema = new Schema(
	{
		from: { required: true, type: Date },
		guildId: { default: null, ref: "Guild", type: ObjectId },
		// Its name then, for a guild that is gone.
		guildName: { default: "", type: String },
		map: { required: true, type: String },
		to: { default: null, type: Date },
		userId: { default: null, ref: "User", type: ObjectId },
	},
	{ collection: "pet_stadium_reigns" }
);

petStadiumReignSchema.index({ map: 1, from: -1 });
petStadiumReignSchema.index(
	{ guildId: 1, to: 1 },
	{ partialFilterExpression: { guildId: { $type: "objectId" } } }
);
petStadiumReignSchema.index({ userId: 1 });

// Every battle for a stadium, won or lost.
const petStadiumBattleSchema = new Schema(
	{
		at: { required: true, type: Date },
		map: { required: true, type: String },
		rounds: {
			default: [],
			type: [
				new Schema(
					{
						challenger: { required: true, type: String },
						defender: { required: true, type: String },
						healthLeft: wholeNumber,
						won: { required: true, type: Boolean },
					},
					{ _id: false }
				),
			],
		},
		// The challenger.
		userId: { ref: "User", required: true, type: ObjectId },
		won: { required: true, type: Boolean },
	},
	{ collection: "pet_stadium_battles" }
);

petStadiumBattleSchema.index({ map: 1, at: -1 });
petStadiumBattleSchema.index({ userId: 1 });

// What a player's pets earned in one UTC day. Paid once, after the day is over.
const petStadiumDaySchema = new Schema(
	{
		cents: wholeNumber,
		// "2026-12-28".
		day: { required: true, type: String },
		open: { default: true, required: true, type: Boolean },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "pet_stadium_days" }
);

petStadiumDaySchema.index({ userId: 1, day: 1 }, { unique: true });
petStadiumDaySchema.index(
	{ day: 1 },
	{ partialFilterExpression: { open: true } }
);

// The stadium of the day of one region: its pets earn double that UTC day. Kept,
// because the hours of a day are still counted after it is over.
const petStadiumPickSchema = new Schema(
	{
		// "2026-12-28".
		day: { required: true, type: String },
		// As PetStadium has it.
		map: { required: true, type: String },
		// One of GAME_SERVER_REGIONS.
		region: { required: true, type: String },
	},
	{ collection: "pet_stadium_picks" }
);

petStadiumPickSchema.index({ day: 1, region: 1 }, { unique: true });

export type PetStadium = InferSchemaType<typeof petStadiumSchema>;
export const PetStadiumModel = defineModel("PetStadium", petStadiumSchema);
export const PetStadiumReignModel = defineModel(
	"PetStadiumReign",
	petStadiumReignSchema
);
export const PetStadiumBattleModel = defineModel(
	"PetStadiumBattle",
	petStadiumBattleSchema
);
export const PetStadiumDayModel = defineModel(
	"PetStadiumDay",
	petStadiumDaySchema
);
export const PetStadiumPickModel = defineModel(
	"PetStadiumPick",
	petStadiumPickSchema
);
