// What the expedition routes answer (#3612). Types only: the zod schemas are in
// ./expeditions-schemas, so the browser does not load them.
import type { ItemDef } from "../inventory";
import type { FamilyPet } from "./breeding-api";
import type { ExpeditionHours, ExpeditionPlaceKey } from "./expeditions";

export interface ExpeditionResult {
	/** In cents. */
	credits: number;
	items: { count: number; item: ItemDef }[];
	log: string[];
	success: boolean;
	/** For each pet. */
	xp: number;
}

/** One line of the travel log, with when it happened. */
export interface ExpeditionEvent {
	at: string;
	text: string;
}

export interface Expedition {
	chancePct: number;
	/** What happened so far, while they are out; `result` has the whole log. */
	events: ExpeditionEvent[];
	hours: number;
	id: string;
	leftAt: string;
	pets: FamilyPet[];
	place: ExpeditionPlaceKey;
	/** Minutes its owner played on the map, each one off the trip. */
	playedMinutes: number;
	/** Null until the pets are back. */
	result: ExpeditionResult | null;
	/** Moves closer while its owner plays on the map. */
	returnsAt: string;
}

export interface ExpeditionsResponse {
	/**
	 * The time the last trip that found an egg was planned to end: its day has
	 * no second one. A trip that is still out is not told.
	 */
	eggFoundAt: string | null;
	now: string;
	/** The last trips that were collected. */
	recent: Expedition[];
	/** Trips that are out, or back and not collected yet. */
	trips: Expedition[];
}

export interface SendPetsRequest {
	hours: ExpeditionHours;
	petIds: string[];
	place: ExpeditionPlaceKey;
}

export interface SendPetsResponse {
	now: string;
	trip: Expedition;
}

export interface CollectExpeditionResponse {
	/** Credits after the reward, in cents. */
	balance: number;
	trip: Expedition;
}

export interface CallBackExpeditionResponse {
	id: string;
}
