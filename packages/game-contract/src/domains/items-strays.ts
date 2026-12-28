// Game contract — items domain: stray pets (#3610). The server decides when a
// pet without an owner turns up, which one it is and who wins it over; pets_tf2
// asks, shows the pet at a safe place and hands in the meals. One pet is out on
// a server at a time, and it belongs to nobody until a meal wins it.
//
// The rarities are pinned to @hype/contracts/pets by a server test; this package
// does not depend on contracts.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { ObjectIdString } from "../common";
import { defineEvent } from "../registry";
import {
	PET_FOOD_ITEM_KEYS,
	PET_GENDER_KEYS,
	PET_RARITY_KEYS,
} from "./items-pets";
import { MapName } from "./maps";

/** `stray`: one nobody had. `abandoned`: one a player released. */
export const STRAY_KINDS = ["stray", "abandoned"] as const;

/** `no_place`: no safe place, or the server does not have the model. */
export const STRAY_GONE_REASONS = ["timeout", "no_place", "map_end"] as const;

export const StrayPetSchema = z.object({
	/** Its tint, "RRGGBB"; empty: none. */
	colour: z.string(),
	/** Small particle system on it; empty: none, and always for an Unusual one. */
	effect: z.string(),
	gender: z.enum(PET_GENDER_KEYS),
	/** Sent back with every meal. */
	id: ObjectIdString,
	kind: z.enum(STRAY_KINDS),
	level: z.number().int().min(1).max(10),
	/** The name its last owner gave it; empty: none. */
	name: z.string(),
	rarity: z.enum(PET_RARITY_KEYS),
	/** How long it stays from now on. */
	secondsLeft: z.number().int().min(1),
	/** Percent of the species' `modelscale`. */
	size: z.number().int().min(1).max(1000),
	/** Skin number of the model. */
	skin: z.number().int().min(0),
	/** Its number in `configs/pets.cfg`. */
	species: z.number().int().min(1),
	/** Effect of an Unusual pet, "<kind> <system>" as `unusual` of a slot; empty: none. */
	unusual: z.string(),
});
export type StrayPetView = z.infer<typeof StrayPetSchema>;

export const itemsStrayNext = defineEvent({
	class: "value",
	description:
		"Ask for the stray pet of this server: about a minute after a map starts and every 5 minutes. The server adds up the active play and answers with a pet when it is time, else with `null`. A pet that is still out comes back with the seconds it has left, also after a crash or a map change. Only official servers get one, and no idle server and no Slender Fortress map.",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perServerPerMinute: 10 },
	payload: z
		.object({
			/** Seconds the players were active since the last request, added up. Time AFK does not count. */
			activeSeconds: z.number().int().min(0).max(1_000_000),
			map: MapName,
			/** The mode the server plays, as the plugins name it; empty: not known. */
			mode: z.string().max(64),
		})
		.strict(),
	result: z.object({ stray: StrayPetSchema.nullable() }),
	serverScoped: true,
	type: "items.stray.next",
});

export const itemsStrayFeed = defineEvent({
	class: "value",
	description:
		"Give the stray pet one owned food, which is used up. It may win the pet over, and then the pet is in the player's inventory; a rare one may run off instead. Refused without using the food up: the pet is gone or somebody else has it (`STRAY_GONE`), no such food (`NOT_OWNED`), or the player won all pets of today (`DAILY_LIMIT`).",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 30 },
	payload: z
		.object({
			/** Empty: the favourite food of the pet, else the smallest the player has. */
			food: z.union([z.literal(""), z.enum(PET_FOOD_ITEM_KEYS)]),
			/** `id` of the pet. */
			stray: ObjectIdString,
		})
		.strict(),
	result: z.object({
		/** The food was the favourite of the species. */
		favourite: z.boolean(),
		/** The food that was used up. */
		food: z.enum(PET_FOOD_ITEM_KEYS),
		/** How many of this food the player still has. */
		left: z.number().int().min(0),
		/** It ran off: nobody can feed it any more. */
		ranOff: z.boolean(),
		/** The player has the pet now. */
		won: z.boolean(),
	}),
	type: "items.stray.feed",
});

export const itemsStrayGone = defineEvent({
	class: "value",
	description:
		"The stray pet left the map without an owner. A released pet waits for another turn. After `no_place` the server gets a new turn sooner. One that is gone already changes nothing.",
	domain: "items",
	emitters: ["pets_tf2"],
	limits: { perServerPerMinute: 10 },
	payload: z
		.object({
			reason: z.enum(STRAY_GONE_REASONS),
			/** `id` of the pet. */
			stray: ObjectIdString,
		})
		.strict(),
	result: z.object({}),
	serverScoped: true,
	type: "items.stray.gone",
});
