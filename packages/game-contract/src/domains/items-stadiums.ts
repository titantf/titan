// Game contract — items domain: pet stadiums (#3613). Every map in the rotation
// has one, and the pets of a guild or of a player hold it. pets_tf2 reads who
// holds the stadium of its map a short time after the map starts and says it in
// chat (`GET /pets/stadium`). Its menu (#6994) shows a player what they can do
// there (`GET /players/:steamId64/stadium`) and hands it in with the events
// below; the server decides every battle and keeps every rule.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { ObjectIdString } from "../common";
import { defineEvent } from "../registry";
import { PET_FOOD_ITEM_KEYS, PET_RARITY_KEYS } from "./items-pets";
import { MapName } from "./maps";

/** `GET /pets/stadium?map=`: who holds the stadium of a map. */
export const PetStadiumResponse = z.object({
	/** The guild with its tag, or the player; empty: nobody holds it. */
	holder: z.string(),
	/** The first pet in it, by name or species; empty: none. */
	lead: z.string(),
	/** How that pet looks, for the one in the spawn rooms; null: none. */
	leadPet: z
		.object({
			/** Its tint, "RRGGBB"; empty: none. */
			colour: z.string(),
			/** Percent of the species' `modelscale`. */
			size: z.number().int().min(1).max(1000),
			/** Skin number of the model. */
			skin: z.number().int().min(0),
			/** Its number in `configs/pets.cfg`. */
			species: z.number().int().min(1),
		})
		.nullable(),
	/** The map as players read it. */
	name: z.string(),
	/** The pets in it. */
	pets: z.number().int(),
	/** False: this map has no stadium. */
	stadium: z.boolean(),
	/** This map has the stadium of the day in the region of the asking server. */
	today: z.boolean(),
	/** The map that has it, as the game calls it, and as players read it; empty: none. */
	todayMap: z.string(),
	todayName: z.string(),
});
export type PetStadiumResponse = z.infer<typeof PetStadiumResponse>;

export const PetStadiumQuery = z.object({ map: MapName });

/** Most pets a player can fight with; pinned to @hype/contracts by a server test. */
export const STADIUM_CHALLENGE_PETS = 3;

/** Most own pets one answer lists. */
export const STADIUM_PETS_MAX = 40;

/** Why a pet can go in now, or not: too young, not enough food, in an open trade. */
export const STADIUM_PET_STATES = ["ready", "baby", "hungry", "trade"] as const;

/** Unix time; 0: none. */
const UnixTime = z.number().int().min(0);

const StadiumPetFields = {
	/** Percent. */
	food: z.number().int().min(0).max(100),
	/** The name its owner gave it; empty: none. */
	name: z.string(),
	/** How strong it is with the food it has. */
	power: z.number().int().min(0),
	rarity: z.enum(PET_RARITY_KEYS),
	/** Its number in `configs/pets.cfg`. */
	species: z.number().int().min(1),
	unusual: z.boolean(),
};

/** `GET /players/:steamId64/stadium?map=`: the stadium of a map for one player. */
export const PlayerStadiumResponse = z.object({
	/** They lost it and can come back then. */
	barredUntil: UnixTime,
	/** The pets in it, in the order they fight. */
	defenders: z.array(
		z.object({
			...StadiumPetFields,
			homeAt: UnixTime,
			/** It is a pet of this player. */
			mine: z.boolean(),
			/** Its owner. */
			player: z.string(),
		})
	),
	foods: z.array(
		z.object({
			count: z.number().int().min(1),
			key: z.enum(PET_FOOD_ITEM_KEYS),
			/** The name of the food, to show. */
			name: z.string(),
		})
	),
	heldSince: UnixTime,
	/** The guild with its tag, or the player; empty: nobody holds it. */
	holder: z.string(),
	/** The map as players read it. */
	name: z.string(),
	/** The player or their guild holds it. */
	own: z.boolean(),
	/** Their pets at home: those that can go first, then the strongest. */
	pets: z
		.array(
			z.object({
				...StadiumPetFields,
				/** The copy (`inventoryId`). */
				copy: ObjectIdString,
				state: z.enum(STADIUM_PET_STATES),
			})
		)
		.max(STADIUM_PETS_MAX),
	/** Nobody can challenge it before that. */
	protectedUntil: UnixTime,
	/** A pet of theirs can go in without a fight. */
	room: z.boolean(),
	/** False: this map has no stadium, or this server can't take part. */
	stadium: z.boolean(),
	/** Credits their pets earned in stadiums today. */
	todayCents: z.number().int().min(0),
});
export type PlayerStadiumResponse = z.infer<typeof PlayerStadiumResponse>;

export const itemsStadiumPlace = defineEvent({
	class: "value",
	description:
		"Put an own pet into the stadium of the map: into an empty one, which is then theirs, or next to the pets of their guild. The pet leaves the inventory until it comes home. Refused: `STADIUM_NOT_FOUND`, `STADIUM_HELD`, `STADIUM_FULL`, `STADIUM_LIMIT`, `STADIUM_BARRED`, `PET_THERE`, `BABY`, `TOO_HUNGRY`, `PET_IN_TRADE`, `ITEM_NOT_FOUND`, `STADIUM_BUSY` (somebody was faster).",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z
		.object({
			map: MapName,
			/** The copy (`inventoryId`). */
			pet: ObjectIdString,
		})
		.strict(),
	result: z.object({
		/** It was empty and is theirs now. */
		first: z.boolean(),
	}),
	type: "items.stadium.place",
});

export const itemsStadiumChallenge = defineEvent({
	class: "value",
	description:
		"Fight for the stadium of the map with up to 3 own pets, in this order. The server rolls the battle once and answers with its rounds; with a win the strongest pet that still stands is in the stadium. Refused as `items.stadium.place`, and with `STADIUM_EMPTY`, `STADIUM_OWN` or `STADIUM_PROTECTED`.",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z
		.object({
			map: MapName,
			/** The copies (`inventoryId`), the first one fights first. */
			pets: z.array(ObjectIdString).min(1).max(STADIUM_CHALLENGE_PETS),
		})
		.strict(),
	result: z.object({
		rounds: z.array(
			z.object({
				/** The pets by name or species. */
				challenger: z.string(),
				defender: z.string(),
				/** What the winner of the round has left. */
				healthLeft: z.number().int().min(0),
				/** The challenger won the round. */
				won: z.boolean(),
			})
		),
		/** The stadium is theirs now. */
		won: z.boolean(),
	}),
	type: "items.stadium.challenge",
});

export const itemsStadiumFeed = defineEvent({
	class: "value",
	description:
		"Give the player's pet in the stadium of the map one owned food, which is used up. Refused without using it up: `NO_PET_THERE`, `PET_FULL`, `NOT_OWNED`.",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 30 },
	payload: z
		.object({ food: z.enum(PET_FOOD_ITEM_KEYS), map: MapName })
		.strict(),
	result: z.object({
		/** How full the pet is now, percent. */
		food: z.number().int().min(0).max(100),
		/** How many of this food the player still has. */
		left: z.number().int().min(0),
	}),
	type: "items.stadium.feed",
});

export const itemsStadiumCallBack = defineEvent({
	class: "value",
	description:
		"Take the player's pet out of the stadium of the map. It is in their inventory again, and what it earned stays theirs. Refused: `NO_PET_THERE`.",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ map: MapName }).strict(),
	result: z.object({}),
	type: "items.stadium.callBack",
});
