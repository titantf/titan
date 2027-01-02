// Requests and answers of /api/pets/breeding, /api/pets/:id/partners and
// /api/pets/family (#2017). ./breeding has the rules, ./breeding-schemas the
// schemas. As everywhere, hidden genes are never sent.
//
// Pure types and data, no zod: web and native import this file.
import type { UnusualEffectView } from "../unusual-effects";
import type { OwnPet } from "./api";
import type { PetNoPair, PetNotReady } from "./breeding";
import type { PetGender } from "./gender";
import type { PetRarity } from "./genes";

/** Most partners `GET /api/pets/:id/partners` lists; those that can now come first. */
export const PET_PARTNERS_LISTED = 100;

/** What a family tree shows of a pet, also of one that is long gone. */
export interface FamilyPet {
	/** Tint "RRGGBB"; "" for none. */
	colour: string;
	/** Particle system on it; "" for none, and for an Unusual pet. */
	effect: string;
	gender: PetGender;
	/** 1 for a pet nobody bred. */
	generation: number;
	/** The name it has now; "" for none, and for a pet that is gone. */
	name: string;
	rarity: PetRarity;
	serial: number;
	/** Percent of the species' normal size. */
	size: number;
	/** Skin number of the model. */
	skin: number;
	/** Its number in pets.cfg. */
	species: number;
	speciesName: string;
	unusual: UnusualEffectView | null;
}

/** A pet with its parents, both or neither. */
export interface FamilyBranch {
	parents: FamilyPet[];
	pet: FamilyPet;
}

/** `GET /api/pets/family/:serial`. */
export interface PetFamilyResponse {
	/** Its parents, each with their own; empty for a pet nobody bred. */
	parents: FamilyBranch[];
	/** Its young, the oldest first. */
	young: FamilyPet[];
}

/** An egg that two pets of the player have. */
export interface BredEgg {
	id: string;
	/** ISO time it was paid. */
	paidAt: string;
	parents: FamilyPet[];
	/** What was paid, in cents. */
	price: number;
	/** ISO time it can hatch. */
	readyAt: string;
}

/** `GET /api/pets/breeding`. */
export interface PetBreedingResponse {
	/** The egg that waits; null when the player can breed. */
	egg: BredEgg | null;
	/** ISO time of the server, for the countdown. */
	now: string;
}

export interface PetPartner {
	pet: OwnPet;
	/** Why it can't be the partner now; null when it can. */
	reason: PetNoPair | PetNotReady | null;
}

/** `GET /api/pets/:id/partners`: the player's pets of the other gender. */
export interface PetPartnersResponse {
	partners: PetPartner[];
	pet: OwnPet;
	/** Why the pet itself can't breed now; null when it can. */
	reason: PetNotReady | null;
}

/** `GET /api/pets/breeding/odds?a=&b=`: what a litter of two own pets costs and gives. */
export interface PetBreedingOddsResponse {
	/** Hours until the egg can hatch. */
	hours: number;
	/** Chance of each trait to be a new one, from neither parent. */
	mutationPct: number;
	/** In cents. */
	price: number;
	/** Rarest last. */
	rarities: { chancePct: number; rarity: PetRarity }[];
	/** Days `a` and `b` rest; null for the last litter of a pet. */
	restDays: (number | null)[];
	species: { chancePct: number; id: number; name: string }[];
	unusualPct: number;
}

/** Body of `POST /api/pets/breeding`. */
export interface BreedPetsRequest {
	/** Inventory ids of the two parents. */
	petIds: string[];
	/** The price the player agreed to, in cents: another one by now is refused. */
	price: number;
}

export interface BreedPetsResponse {
	/** Credits left, in cents. */
	balance: number;
	egg: BredEgg;
}

/** `POST /api/pets/breeding/:id/hatch`. */
export interface HatchBredEggResponse {
	pet: OwnPet;
}
