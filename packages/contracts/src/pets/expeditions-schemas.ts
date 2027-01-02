// The answers and bodies of ./expeditions-api as schemas (#3612), for the route
// docs and the body checks. `EXPEDITION_SCHEMAS_MATCH_TYPES` fails the type
// check when the two differ.
import { z } from "zod";

import { itemDefSchema } from "../inventory-schemas";
import {
	EXPEDITION_HOURS,
	EXPEDITION_MAX_PETS,
	EXPEDITION_PLACE_KEYS,
} from "./expeditions";
import type {
	CallBackExpeditionResponse,
	CollectExpeditionResponse,
	ExpeditionsResponse,
	SendPetsRequest,
	SendPetsResponse,
} from "./expeditions-api";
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

const expeditionSchema = z.object({
	chancePct: z.number(),
	events: z.array(z.object({ at: z.string(), text: z.string() })),
	hours: z.number(),
	id: z.string(),
	leftAt: z.string(),
	pets: z.array(familyPetSchema),
	place: z.enum(EXPEDITION_PLACE_KEYS),
	playedMinutes: z.number(),
	result: z
		.object({
			credits: z.number(),
			items: z.array(z.object({ count: z.number(), item: itemDefSchema })),
			log: z.array(z.string()),
			success: z.boolean(),
			xp: z.number(),
		})
		.nullable(),
	returnsAt: z.string(),
});

export const expeditionsResponseSchema = z.object({
	eggFoundAt: z.string().nullable(),
	now: z.string(),
	recent: z.array(expeditionSchema),
	trips: z.array(expeditionSchema),
});

export const sendPetsRequestSchema = z.object({
	hours: z.literal(EXPEDITION_HOURS),
	petIds: z
		.array(inventoryId)
		.min(1)
		.max(EXPEDITION_MAX_PETS)
		.refine((ids) => new Set(ids).size === ids.length, {
			message: "Pick each pet once.",
		}),
	place: z.enum(EXPEDITION_PLACE_KEYS),
});

export const sendPetsResponseSchema = z.object({
	now: z.string(),
	trip: expeditionSchema,
});

export const collectExpeditionResponseSchema = z.object({
	balance: z.number(),
	trip: expeditionSchema,
});

export const callBackExpeditionResponseSchema = z.object({ id: z.string() });

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : never) : never;

export const EXPEDITION_SCHEMAS_MATCH_TYPES: [
	Same<z.infer<typeof expeditionsResponseSchema>, ExpeditionsResponse>,
	Same<z.infer<typeof sendPetsRequestSchema>, SendPetsRequest>,
	Same<z.infer<typeof sendPetsResponseSchema>, SendPetsResponse>,
	Same<
		z.infer<typeof collectExpeditionResponseSchema>,
		CollectExpeditionResponse
	>,
	Same<
		z.infer<typeof callBackExpeditionResponseSchema>,
		CallBackExpeditionResponse
	>,
] = [true, true, true, true, true];
