// The answers and bodies of ./stadiums-api as schemas (#3613), for the route docs
// and the body checks. `STADIUM_SCHEMAS_FIT_TYPES` fails the type check when an
// answer no longer fits its schema.
import { z } from "zod";

import { guildLandOwnerSchema } from "../farm-guild-land";
import { playerRefSchema } from "../player-ref";
import { PET_FOOD_KEYS, type PetFoodKey } from "./care";
import { PET_GENDERS } from "./gender";
import { PET_RARITIES } from "./genes";
import { STADIUM } from "./stadiums";
import type {
	StadiumChallengeRequest,
	StadiumChallengeResponse,
	StadiumDetail,
	StadiumPetRequest,
	StadiumsResponse,
} from "./stadiums-api";

const inventoryId = z.string().regex(/^[0-9a-f]{24}$/i);

const familyPetSchema = z.object({
	colour: z.string(),
	effect: z.string(),
	gender: z.enum(PET_GENDERS),
	generation: z.number(),
	name: z.string(),
	rarity: z.enum(PET_RARITIES),
	serial: z.number(),
	size: z.number(),
	skin: z.number(),
	species: z.number(),
	speciesName: z.string(),
	unusual: z.object({ id: z.number(), name: z.string() }).nullable(),
});

const holderSchema = z.object({
	guild: guildLandOwnerSchema.nullable(),
	player: playerRefSchema.nullable(),
});

const rowSchema = z.object({
	heldSince: z.string().nullable(),
	holder: holderSchema.nullable(),
	file: z.string(),
	lead: familyPetSchema.nullable(),
	map: z.string(),
	name: z.string(),
	pets: z.number().int(),
	playing: z.number().int(),
	protectedUntil: z.string().nullable(),
	today: z.boolean(),
});

const fightSchema = z.object({
	at: z.string(),
	challenger: playerRefSchema.nullable(),
	rounds: z.array(
		z.object({
			challenger: z.string(),
			defender: z.string(),
			healthLeft: z.number().int(),
			won: z.boolean(),
		})
	),
	won: z.boolean(),
});

export const stadiumsResponseSchema = z.object({
	guilds: z.array(
		z.object({
			guild: guildLandOwnerSchema,
			held: z.number().int(),
			hours: z.number().int(),
		})
	),
	here: z.string().nullable(),
	mine: z.array(rowSchema),
	now: z.string(),
	page: z.number().int(),
	pages: z.number().int(),
	rows: z.array(rowSchema),
	todayCents: z.number().int(),
	total: z.number().int(),
});

export const stadiumDetailSchema = rowSchema.extend({
	battles: z.array(fightSchema),
	defenders: z.array(
		z.object({
			food: z.number(),
			homeAt: z.string(),
			mine: z.boolean(),
			pet: familyPetSchema,
			placedAt: z.string(),
			player: playerRefSchema.nullable(),
			power: z.number().int(),
		})
	),
	history: z.array(
		z.object({
			from: z.string(),
			guildName: z.string(),
			holder: holderSchema,
			to: z.string().nullable(),
		})
	),
	inRotation: z.boolean(),
	now: z.string(),
	you: z
		.object({
			barredUntil: z.string().nullable(),
			here: z.boolean(),
			inGuild: z.boolean(),
			own: z.boolean(),
			todayCents: z.number().int(),
		})
		.nullable(),
});

export const stadiumChallengeResponseSchema = z.object({
	fight: fightSchema,
	stadium: stadiumDetailSchema,
});

/* -------------------------------- requests -------------------------------- */

export const stadiumListQuerySchema = z.object({
	page: z.coerce.number().int().min(1).max(1000).default(1),
	q: z.string().trim().max(60).default(""),
});

export const stadiumMapParamSchema = z.object({
	map: z.string().min(1).max(100),
});

export const stadiumPetRequestSchema = z.object({ petId: inventoryId });

export const stadiumChallengeRequestSchema = z.object({
	petIds: z
		.array(inventoryId)
		.min(1)
		.max(STADIUM.challengePets)
		.refine((ids) => new Set(ids).size === ids.length, {
			message: "Pick each pet once.",
		}),
});

export const stadiumFeedRequestSchema = z.object({
	food: z.enum(PET_FOOD_KEYS as [PetFoodKey, ...PetFoodKey[]]),
});

type Fits<A, B> = [A] extends [B] ? true : never;

export const STADIUM_SCHEMAS_FIT_TYPES: [
	Fits<StadiumsResponse, z.infer<typeof stadiumsResponseSchema>>,
	Fits<StadiumDetail, z.infer<typeof stadiumDetailSchema>>,
	Fits<
		StadiumChallengeResponse,
		z.infer<typeof stadiumChallengeResponseSchema>
	>,
	Fits<z.infer<typeof stadiumPetRequestSchema>, StadiumPetRequest>,
	Fits<z.infer<typeof stadiumChallengeRequestSchema>, StadiumChallengeRequest>,
] = [true, true, true, true, true];
