// The answers and bodies of /api/pets/mine/* (#4585) as schemas, for the route
// docs and the body checks. ./mine has the plain types;
// `MY_PETS_SCHEMAS_MATCH_TYPES` fails the type check when the two differ.
import { z } from "zod";

import type { FeedPetsJobRequest, SellPetsJobRequest } from "../bulk-jobs";
import { ownPetSchema } from "./api-schemas";
import {
	type AwayPetsResponse,
	type FavouritePetsRequest,
	type FavouritePetsResponse,
	MY_PETS_PICK_MAX,
	PET_AWAY,
} from "./mine";

const petId = z.string().regex(/^[0-9a-f]{24}$/i);
const petIds = z.array(petId).min(1).max(MY_PETS_PICK_MAX);

/** Made once per press; the same key again is the same job. */
const pressKey = z.string().trim().min(8).max(100);

export const awayPetsResponseSchema = z.object({
	pets: z.array(
		z.object({
			listingId: z.string().nullable(),
			pet: ownPetSchema,
			place: z.string().nullable(),
			priceCents: z.number().int().nullable(),
			until: z.string().nullable(),
			where: z.enum(PET_AWAY),
		})
	),
});

export const favouritePetsRequestSchema = z.object({
	favourite: z.boolean(),
	ids: petIds,
});

export const favouritePetsResponseSchema = z.object({
	favourite: z.boolean(),
	updated: z.number().int(),
});

export const feedPetsJobRequestSchema = z.object({
	ids: petIds,
	key: pressKey,
});

export const sellPetsJobRequestSchema = z.object({
	items: z
		.array(z.object({ id: petId, priceCents: z.number().int().min(1) }))
		.min(1)
		.max(MY_PETS_PICK_MAX),
	key: pressKey,
});

// Compile-time check: the schemas describe exactly the exported types.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;
export const MY_PETS_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof awayPetsResponseSchema>, AwayPetsResponse>,
	Same<z.infer<typeof favouritePetsRequestSchema>, FavouritePetsRequest>,
	Same<z.infer<typeof favouritePetsResponseSchema>, FavouritePetsResponse>,
	Same<z.infer<typeof feedPetsJobRequestSchema>, FeedPetsJobRequest>,
	Same<z.infer<typeof sellPetsJobRequestSchema>, SellPetsJobRequest>,
] = [true, true, true, true, true];
