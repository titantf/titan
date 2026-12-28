// The answers of /api/pets/dex* (#3608) as schemas, for the route docs. ./dex
// has the plain types; `PET_DEX_SCHEMAS_MATCH_TYPES` fails the type check when
// the two differ.
import { z } from "zod";

import { playerRefSchema } from "../player-ref";
import { ownPetSchema } from "./api-schemas";
import type {
	PetDexMineResponse,
	PetDexResponse,
	PetDexSpeciesResponse,
} from "./dex";
import { PET_RARITIES } from "./genes";

const rarity = z.enum(PET_RARITIES);

const numbersSchema = z.object({
	exist: z.number(),
	id: z.number(),
	owners: z.number(),
	rarities: z.array(z.object({ count: z.number(), rarity })),
});

export const petDexResponseSchema = z.object({
	computedAt: z.string().nullable(),
	species: z.array(numbersSchema),
});

export const petDexSpeciesResponseSchema = numbersSchema.extend({
	computedAt: z.string().nullable(),
	first: z
		.object({ at: z.string(), player: playerRefSchema.nullable() })
		.nullable(),
	forSale: z.array(
		z.object({
			itemId: z.string(),
			listed: z.number(),
			lowest: z.number(),
			rarity,
		})
	),
	seen: z.array(z.object({ at: z.string(), map: z.string() })),
});

export const petDexMineResponseSchema = z.object({
	pets: z.array(ownPetSchema),
	total: z.number(),
});

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

/** Compile-time proof that every schema has exactly the fields of its type. */
export const PET_DEX_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof petDexResponseSchema>, PetDexResponse>,
	Same<z.infer<typeof petDexSpeciesResponseSchema>, PetDexSpeciesResponse>,
	Same<z.infer<typeof petDexMineResponseSchema>, PetDexMineResponse>,
] = [true, true, true];
