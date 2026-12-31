// The My pets page (#4585): the pets of a player that are not in their bag,
// and what they can do with several pets at once. The pets in the bag are
// `GET /api/pets`. Feeding and selling several are bulk jobs (../bulk-jobs).
//
// - `GET /api/pets/mine/away` (`AwayPetsResponse`)
// - `POST /api/pets/mine/favourite` (`FavouritePetsRequest`)
//
// Pure types and data, no zod: web and native import this file.
import type { OwnPet } from "./api";

/** On an expedition, in a stadium, on the Market, or in an auction. */
export const PET_AWAY = ["trip", "stadium", "sale", "auction"] as const;
export type PetAway = (typeof PET_AWAY)[number];

/** Most pets one request names. */
export const MY_PETS_PICK_MAX = 2000;

/** A pet that is somewhere else and still belongs to the player. */
export interface AwayPet {
	/** The listing or the auction; null for a trip or a stadium. */
	listingId: string | null;
	pet: OwnPet;
	/** The map of the trip or the stadium; null for a sale. */
	place: string | null;
	/** Asking price, or the bid so far, in cents; null for one that asks for items. */
	priceCents: number | null;
	/** ISO time the trip or the auction ends; null for no fixed end. */
	until: string | null;
	where: PetAway;
}

export interface AwayPetsResponse {
	pets: AwayPet[];
}

export interface FavouritePetsRequest {
	favourite: boolean;
	ids: string[];
}

export interface FavouritePetsResponse {
	favourite: boolean;
	/** How many of the pets were found. */
	updated: number;
}
