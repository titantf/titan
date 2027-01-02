// Game contract — items domain: pet expeditions (#6995). `!pets trip` of
// pets_tf2 sends pets out, sends the last team again and collects. The website
// keeps the trips, their maps and their rules; the plugin shows what it answers.
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { Cents, ObjectIdString } from "../common";
import { defineEvent } from "../registry";

/** Most pets of one trip. */
export const PET_TRIP_PETS_MAX = 3;

/** Most pets the read `pets/trips/team` lists; those that can go come first. */
export const PET_TRIP_LIST_MAX = 100;

/**
 * Notice sent to the server a player is on when their pets are back from an
 * expedition: `{ place }`, the name of the map.
 */
export const ITEMS_TRIP_BACK_NOTICE = "items.tripBack";

/** Key of an expedition map, as the read `pets/trips` lists them. */
const PlaceKey = z.string().regex(/^[a-z0-9_]{1,64}$/, "Invalid map");
const Hours = z.number().int().min(1).max(24);
const Percent = z.number().int().min(0).max(100);

const SentTrip = z.object({
	/** The chance in percent that the trip goes well. */
	chance: Percent,
	/** The name of the map. */
	place: z.string(),
	/** Until the pets are back; play on that map makes it shorter. */
	secondsLeft: z.number().int().min(0),
});

/* --------------------------------- events ---------------------------------- */

export const itemsPetTripSend = defineEvent({
	class: "value",
	description:
		"Send pets out on an expedition. The website works the trip out now and pays it once, when it is collected. Refused: no trip is free (`EXPEDITION_BUSY`), the map is not open today (`EXPEDITION_CLOSED`), or a pet can't go (`ITEM_NOT_FOUND`, `BABY`, `TOO_HUNGRY`, `PET_IN_TRADE`).",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z
		.object({
			hours: Hours,
			/** The pets (`inventoryId`), each once. */
			pets: z.array(ObjectIdString).min(1).max(PET_TRIP_PETS_MAX),
			place: PlaceKey,
		})
		.strict(),
	result: SentTrip,
	type: "items.pet.trip.send",
});

export const itemsPetTripAgain = defineEvent({
	class: "value",
	description:
		"Send the pets of a collected expedition to the same map for the same hours. Refused as `items.pet.trip.send` is, and when the trip is not collected (`EXPEDITION_NOT_COLLECTED`) or a pet of it is no longer theirs (`TEAM_CHANGED`).",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ trip: ObjectIdString }).strict(),
	result: SentTrip,
	type: "items.pet.trip.again",
});

export const itemsPetTripCollect = defineEvent({
	class: "value",
	description:
		"Take the pets of an expedition that is over home, with what they found. A trip pays once: one that is collected already is refused (`EXPEDITION_COLLECTED`), and so is one whose pets are still out (`EXPEDITION_NOT_BACK`).",
	domain: "items",
	emitters: ["pets_tf2"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ trip: ObjectIdString }).strict(),
	result: z.object({
		credits: Cents,
		/** The items they found, to show: "2 Sandvich, 1 Pet Egg"; empty: none. */
		found: z.string(),
		/** The name of the map. */
		place: z.string(),
		/** The trip went well. */
		success: z.boolean(),
		/** XP that each of the pets got. */
		xp: z.number().int().min(0),
	}),
	type: "items.pet.trip.collect",
});

/* ---------------------------------- reads ---------------------------------- */

/** Answer of the read `pets/trips` of a player: their expeditions, and where pets can go. */
export const PlayerTripsResponse = z.object({
	/** The last collected trip, for "the same team again"; null: none. */
	again: z
		.object({
			hours: Hours,
			id: ObjectIdString,
			/** The name of its map. */
			place: z.string(),
		})
		.nullable(),
	/** Trips the player can still send. */
	free: z.number().int().min(0),
	/** The hours a trip can last. */
	hours: z.array(Hours),
	/** The maps that are open now, those of the day first. */
	places: z.array(
		z.object({
			/** Open today only, with the better finds. */
			daily: z.boolean(),
			key: PlaceKey,
			/** The name of its level, to show: "Easy". */
			level: z.string(),
			name: z.string(),
		})
	),
	/** The trips that are not collected. */
	trips: z.array(
		z.object({
			id: ObjectIdString,
			/** The names of the pets, to show: "Rex and Tuna". */
			pets: z.string(),
			/** The name of the map. */
			place: z.string(),
			/** Until they are back; 0: they are, and can be collected. */
			secondsLeft: z.number().int().min(0),
		})
	),
});
export type PlayerTrips = z.infer<typeof PlayerTripsResponse>;

export const TripTeamQuery = z.object({
	hours: z.coerce.number().int().min(1).max(24),
	place: PlaceKey,
});

/** Why a pet can't go; empty: it can. */
export const PET_TRIP_STAYS = ["", "baby", "hungry", "trade"] as const;

/** Answer of the read `pets/trips/team`: the pets for one map and one length. */
export const TripTeamResponse = z.object({
	/** The food each pet uses up; one with less stays. */
	food: z.number().int().min(0),
	maxChance: Percent,
	minChance: Percent,
	/** Those that can go first, and of them the ones that help most. */
	pets: z
		.array(
			z.object({
				/** What it adds to the chance, in tenths of a percent: 215 is 21.5 %. */
				adds: z.number().int().min(0),
				/** The copy (`inventoryId`). */
				copy: ObjectIdString,
				/** Its name, or that of its species. */
				name: z.string(),
				stays: z.enum(PET_TRIP_STAYS),
			})
		)
		.max(PET_TRIP_LIST_MAX),
});
export type TripTeam = z.infer<typeof TripTeamResponse>;
