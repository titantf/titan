// The answers and bodies of ./breeding-api as schemas (#2017), for the route
// docs and the body checks. `BREEDING_SCHEMAS_MATCH_TYPES` fails the type check
// when the two differ.
import { z } from "zod";

import { ownPetSchema } from "./api-schemas";
import { PET_NO_PAIR, PET_NOT_READY } from "./breeding";
import type {
	BreedPetsRequest,
	BreedPetsResponse,
	HatchBredEggResponse,
	PetBreedingOddsResponse,
	PetBreedingResponse,
	PetFamilyResponse,
	PetPartnersResponse,
} from "./breeding-api";
import { PET_GENDERS } from "./gender";
import { PET_RARITIES } from "./genes";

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

export const bredEggSchema = z.object({
	id: z.string(),
	paidAt: z.string(),
	parents: z.array(familyPetSchema),
	price: z.number(),
	readyAt: z.string(),
});

export const petFamilyResponseSchema = z.object({
	parents: z.array(
		z.object({ parents: z.array(familyPetSchema), pet: familyPetSchema })
	),
	young: z.array(familyPetSchema),
});

export const petBreedingResponseSchema = z.object({
	egg: bredEggSchema.nullable(),
	now: z.string(),
});

export const petPartnersResponseSchema = z.object({
	partners: z.array(
		z.object({
			pet: ownPetSchema,
			reason: z.enum([...PET_NO_PAIR, ...PET_NOT_READY]).nullable(),
		})
	),
	pet: ownPetSchema,
	reason: z.enum(PET_NOT_READY).nullable(),
});

/** Query of `GET /api/pets/breeding/odds`. */
export const petBreedingOddsQuerySchema = z.object({
	a: inventoryId,
	b: inventoryId,
});

export const petBreedingOddsResponseSchema = z.object({
	hours: z.number(),
	mutationPct: z.number(),
	price: z.number(),
	rarities: z.array(
		z.object({ chancePct: z.number(), rarity: z.enum(PET_RARITIES) })
	),
	restDays: z.array(z.number().nullable()),
	species: z.array(
		z.object({ chancePct: z.number(), id: z.number(), name: z.string() })
	),
	unusualPct: z.number(),
});

export const breedPetsRequestSchema = z.object({
	petIds: z.array(inventoryId).length(2),
	price: z.number().int().min(0),
});

export const breedPetsResponseSchema = z.object({
	balance: z.number(),
	egg: bredEggSchema,
});

export const hatchBredEggResponseSchema = z.object({ pet: ownPetSchema });

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/** Compile-time proof that every schema has exactly the fields of its type. */
export const BREEDING_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof petFamilyResponseSchema>, PetFamilyResponse>,
	Same<z.infer<typeof petBreedingResponseSchema>, PetBreedingResponse>,
	Same<z.infer<typeof petPartnersResponseSchema>, PetPartnersResponse>,
	Same<z.infer<typeof petBreedingOddsResponseSchema>, PetBreedingOddsResponse>,
	Same<z.infer<typeof breedPetsRequestSchema>, BreedPetsRequest>,
	Same<z.infer<typeof breedPetsResponseSchema>, BreedPetsResponse>,
	Same<z.infer<typeof hatchBredEggResponseSchema>, HatchBredEggResponse>,
] = [true, true, true, true, true, true, true];
