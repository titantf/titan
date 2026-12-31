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

export interface Expedition {
	chancePct: number;
	hours: number;
	id: string;
	leftAt: string;
	pets: FamilyPet[];
	place: ExpeditionPlaceKey;
	/** Null until the pets are back. */
	result: ExpeditionResult | null;
	returnsAt: string;
}

export interface ExpeditionsResponse {
	/** When the last trip that found an egg was back; one still out is not told. */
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
