// Stray pets (#3610): one row per pet that is, was or will be out on a game
// server without an owner, and one clock per server. A released pet is held by
// its row (services/inventory/holds.ts, `refType` "StrayPet") until somebody
// wins it over; a stray becomes a copy only then.
import { PET_RARITIES } from "@hype/contracts/pets/genes";
import { type InferSchemaType, Schema } from "mongoose";

import { defineModel } from "../lib/model";
import { itemPetSchema } from "./item-pet";

const { ObjectId } = Schema.Types;

export const PET_STRAY_KINDS = ["stray", "abandoned"] as const;

/** - waiting: a released pet, until a server has a turn for it
 *  - out: on `serverId`, until `endsAt`
 *  - adopted: `adoptedBy` has it
 *  - gone: a stray nobody won over, or a released pet that was deleted */
export const PET_STRAY_STATES = ["waiting", "out", "adopted", "gone"] as const;

const petStraySchema = new Schema(
	{
		adoptedAt: { type: Date },
		adoptedBy: { ref: "User", type: ObjectId },
		endsAt: { type: Date },
		kind: { enum: PET_STRAY_KINDS, required: true, type: String },
		/** Where it was out last. */
		map: { type: String },
		/** Meals it got. Every meal changes it, so two at once never both win. */
		meals: { default: 0, min: 0, type: Number },
		outAt: { type: Date },
		pet: { required: true, type: itemPetSchema },
		rarity: { enum: [...PET_RARITIES], required: true, type: String },
		releasedAt: { type: Date },
		/** Who released it. */
		releasedBy: { ref: "User", type: ObjectId },
		serverId: { ref: "GameServer", type: ObjectId },
		state: { enum: PET_STRAY_STATES, required: true, type: String },
		/** Effect id of an Unusual pet. */
		unusual: { type: Number },
		/** A released pet waits since then; the longest wait has the next turn. */
		waitsSince: { type: Date },
	},
	{ collection: "pet_strays" }
);
// One at a time on a server, also when two requests come at once.
petStraySchema.index(
	{ serverId: 1 },
	{ partialFilterExpression: { state: "out" }, unique: true }
);
petStraySchema.index({ state: 1, waitsSince: 1 });
petStraySchema.index({ "pet.species": 1, outAt: -1 });
petStraySchema.index({ adoptedBy: 1, adoptedAt: -1 });
petStraySchema.index({ releasedBy: 1 });

export const PetStrayModel = defineModel("PetStray", petStraySchema);
export type PetStray = InferSchemaType<typeof petStraySchema>;

/** How much a server played since its last stray pet. */
const petStrayClockSchema = new Schema(
	{
		/** When it last asked. */
		askedAt: { required: true, type: Date },
		/** Active seconds until the next pet; another number after each. */
		due: { min: 0, required: true, type: Number },
		/** Active seconds of all its players together. */
		seconds: { min: 0, required: true, type: Number },
		serverId: {
			ref: "GameServer",
			required: true,
			type: ObjectId,
			unique: true,
		},
	},
	{ collection: "pet_stray_clocks" }
);

export const PetStrayClockModel = defineModel(
	"PetStrayClock",
	petStrayClockSchema
);
