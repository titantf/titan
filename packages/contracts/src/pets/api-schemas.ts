// The answers and bodies of /api/pets/* (#1608) as schemas, for the route docs
// and the body checks. ./api has the plain types that web and native import;
// `PET_SCHEMAS_MATCH_TYPES` fails the type check when the two differ.
import { z } from "zod";

import { itemDefSchema } from "../inventory-schemas";
import type {
	FeedPetRequest,
	FeedPetResponse,
	HatchPetRequest,
	HatchPetResponse,
	OwnPet,
	PetBookResponse,
	PetLooksResponse,
	PetOddsResponse,
	PetsResponse,
	PetView,
	PublicPetResponse,
	ReleasePetResponse,
	RenamePetRequest,
	RenamePetResponse,
	SetPetLookRequest,
	SetPetLookResponse,
	SetPetTitleRequest,
	SetPetTitleResponse,
} from "./api";
import { PET_FOOD_KEYS, PET_HUNGER, type PetFoodKey } from "./care";
import { petStatsSchema } from "./copy-schema";
import { PET_EARNED_TITLE_KEYS } from "./earned-titles";
import { PET_EGG_KEYS, petEggFunction } from "./eggs";
import { PET_GENDERS } from "./gender";
import { PET_MOODS, PET_PERKS, PET_RARITIES } from "./genes";
import { SPECIAL_EGG_KEYS, specialEggFunction } from "./special-eggs";

/** Longer than any name a pet can have; the name check gives the real answer. */
const NAME_BODY_MAX = 200;

const foodKey = z.enum(PET_FOOD_KEYS as [PetFoodKey, ...PetFoodKey[]]);

const inventoryId = z.string().regex(/^[0-9a-f]{24}$/i);

const earnedKey = z.enum(PET_EARNED_TITLE_KEYS);

const unusualSchema = z.object({ id: z.number(), name: z.string() }).nullable();

const perkSchema = z.object({ key: z.enum(PET_PERKS), tenths: z.number() });

export const petViewSchema = z.object({
	born: z.string(),
	colour: z.string(),
	effect: z.string(),
	favouriteFood: foodKey,
	gender: z.enum(PET_GENDERS),
	generation: z.number(),
	grownAt: z.string().nullable(),
	id: z.string(),
	item: itemDefSchema,
	level: z.number(),
	litters: z.number(),
	mood: z.enum(PET_MOODS),
	name: z.string(),
	nextLevelXp: z.number().nullable(),
	parents: z.array(z.number()),
	perks: z.array(perkSchema),
	rarity: z.enum(PET_RARITIES),
	restsUntil: z.string().nullable(),
	serial: z.number().nullable(),
	shiny: z.boolean().optional(),
	size: z.number(),
	skin: z.number(),
	species: z.number(),
	speciesName: z.string(),
	stats: petStatsSchema,
	title: z
		.object({
			colour: z.string(),
			earned: earnedKey.nullable(),
			id: z.string().nullable(),
			text: z.string(),
			unusual: unusualSchema,
		})
		.nullable(),
	unusual: unusualSchema,
	xp: z.number(),
});

export const ownPetSchema = petViewSchema.extend({
	earnedTitles: z.array(earnedKey),
	equipped: z.boolean(),
	favourite: z.boolean(),
	food: z.number(),
	hunger: z.enum(PET_HUNGER),
	inLoadout: z.boolean(),
	perksNow: z.array(perkSchema),
});

export const petsResponseSchema = z.object({
	eggs: z.array(
		z.object({ count: z.number(), id: z.string(), item: itemDefSchema })
	),
	foods: z.array(
		z.object({
			count: z.number(),
			fill: z.number(),
			item: itemDefSchema,
			key: foodKey,
			name: z.string(),
		})
	),
	look: z
		.object({
			colour: z.string(),
			skin: z.number(),
			species: z.number(),
			speciesName: z.string(),
		})
		.nullable(),
	page: z.number(),
	pages: z.number(),
	pets: z.array(ownPetSchema),
	titles: z.array(
		z.object({
			colour: z.string(),
			id: z.string(),
			item: itemDefSchema,
			onPet: z.string().nullable(),
			text: z.string(),
			unusual: unusualSchema,
		})
	),
	total: z.number(),
	worn: ownPetSchema.nullable(),
});

export const hatchPetRequestSchema = z.object({
	eggId: inventoryId,
});

export const hatchPetResponseSchema = z.object({
	eggId: z.string(),
	eggImage: z.string(),
	pet: ownPetSchema,
});

export const feedPetRequestSchema = z.object({ food: foodKey });

export const feedPetResponseSchema = z.object({
	favourite: z.boolean(),
	left: z.number(),
	pet: ownPetSchema,
});

export const renamePetRequestSchema = z.object({
	name: z.string().max(NAME_BODY_MAX),
});

export const renamePetResponseSchema = z.object({ pet: ownPetSchema });

export const setPetTitleRequestSchema = z
	.object({ earned: earnedKey.nullable(), id: inventoryId.nullable() })
	.refine(({ earned, id }) => !(earned && id), {
		message: "A pet wears one title: send earned or id, not both",
	});

export const setPetTitleResponseSchema = z.object({ pet: ownPetSchema });

export const petLooksResponseSchema = z.object({
	look: z.number().nullable(),
	options: z.array(
		z.object({
			id: z.number(),
			name: z.string(),
			owned: z.boolean(),
			picture: z.string(),
			plus: z.boolean(),
		})
	),
});

export const setPetLookRequestSchema = z.object({
	look: z.number().int().min(1).nullable(),
});

export const setPetLookResponseSchema = z.object({
	look: z.number().nullable(),
});

export const publicPetResponseSchema = z.object({
	owner: z.object({
		avatar: z.string(),
		name: z.string(),
		steamId: z.string(),
	}),
	pet: petViewSchema,
});

/** Query of `GET /api/pets/odds`. */
export const petOddsQuerySchema = z.object({
	egg: z
		.enum([
			...PET_EGG_KEYS.map(petEggFunction),
			...SPECIAL_EGG_KEYS.map(specialEggFunction),
		] as [string, ...string[]])
		.optional(),
});

export const petOddsResponseSchema = z.object({
	colourPct: z.number(),
	perks: z.array(z.enum(PET_PERKS)),
	rarities: z.array(
		z.object({
			chancePct: z.number(),
			effectPct: z.number(),
			rarity: z.enum(PET_RARITIES),
			secondPerkPct: z.number(),
		})
	),
	skinPct: z.number(),
	species: z.array(
		z.object({ chancePct: z.number(), id: z.number(), name: z.string() })
	),
	unusual: z.object({ chancePct: z.number(), effects: z.number() }),
});

export const petBookResponseSchema = z.object({
	colours: z.array(z.object({ colour: z.string(), found: z.boolean() })),
	owner: z.object({
		avatar: z.string(),
		isOwner: z.boolean(),
		maxSlots: z.number(),
		name: z.string(),
		privateInventory: z.boolean(),
		privateProfile: z.boolean(),
		steamId: z.string(),
	}),
	rarities: z.array(
		z.object({ found: z.boolean(), rarity: z.enum(PET_RARITIES) })
	),
	species: z.array(
		z.object({
			found: z.boolean(),
			id: z.number(),
			name: z.string(),
			now: z.number(),
		})
	),
	unusual: z.object({
		found: z.array(z.object({ id: z.number(), name: z.string() })),
		total: z.number(),
	}),
});

export const releasePetResponseSchema = z.object({ released: z.string() });

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/** Compile-time proof that every schema has exactly the fields of its type. */
export const PET_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof petViewSchema>, PetView>,
	Same<z.infer<typeof ownPetSchema>, OwnPet>,
	Same<z.infer<typeof petsResponseSchema>, PetsResponse>,
	Same<z.infer<typeof hatchPetRequestSchema>, HatchPetRequest>,
	Same<z.infer<typeof hatchPetResponseSchema>, HatchPetResponse>,
	Same<z.infer<typeof feedPetRequestSchema>, FeedPetRequest>,
	Same<z.infer<typeof feedPetResponseSchema>, FeedPetResponse>,
	Same<z.infer<typeof renamePetRequestSchema>, RenamePetRequest>,
	Same<z.infer<typeof renamePetResponseSchema>, RenamePetResponse>,
	Same<z.infer<typeof petLooksResponseSchema>, PetLooksResponse>,
	Same<z.infer<typeof setPetLookRequestSchema>, SetPetLookRequest>,
	Same<z.infer<typeof setPetLookResponseSchema>, SetPetLookResponse>,
	Same<z.infer<typeof setPetTitleRequestSchema>, SetPetTitleRequest>,
	Same<z.infer<typeof setPetTitleResponseSchema>, SetPetTitleResponse>,
	Same<z.infer<typeof publicPetResponseSchema>, PublicPetResponse>,
	Same<z.infer<typeof petOddsResponseSchema>, PetOddsResponse>,
	Same<z.infer<typeof petBookResponseSchema>, PetBookResponse>,
	Same<z.infer<typeof releasePetResponseSchema>, ReleasePetResponse>,
] = [
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
	true,
];
