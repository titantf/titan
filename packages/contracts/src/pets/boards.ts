// The three pet boards (#2592) of GET /api/stats/leaderboards/pets.
import type { PlayerRef } from "../stats";
import type { UnusualEffectView } from "../unusual-effects";
import { PET_RARITY_ODDS, type PetRarity } from "./genes";
import { UNUSUAL_PET_CHANCE_PCT } from "./unusual";

/** The three boards, in the order of the page's switch. */
export const PET_BOARDS = ["level", "species", "rarest"] as const;
export type PetBoardId = (typeof PET_BOARDS)[number];

/** What a board shows of a pet. */
export interface PetBoardPet {
	/** The name its owner gave it; "" without one. */
	name: string;
	rarity: PetRarity;
	speciesName: string;
	unusual: UnusualEffectView | null;
}

/** A player's highest pet. */
export interface PetLevelRow {
	level: number;
	pet: PetBoardPet;
	player: PlayerRef;
	rank: number;
	xp: number;
}

/** How many of the species a player has found. */
export interface PetSpeciesRow {
	found: number;
	player: PlayerRef;
	rank: number;
}

/** A player's rarest pet. */
export interface PetRarestRow {
	/** One in this many shop eggs gives such a pet (`petOneIn`). */
	oneIn: number;
	pet: PetBoardPet;
	player: PlayerRef;
	rank: number;
}

export interface PetsLeaderboard {
	/** ISO time the boards were worked out. */
	computedAt: string;
	level: PetLevelRow[];
	rarest: PetRarestRow[];
	species: PetSpeciesRow[];
	/** How many species there are to find. */
	speciesTotal: number;
}

/**
 * One in how many Pet Eggs from the shop gives this rarity, and an Unusual
 * effect when the pet has one. The same for a pet from another egg or parents,
 * so the board compares pets and not where they came from.
 */
export const petOneIn = (rarity: PetRarity, unusual: boolean): number =>
	Math.round(
		(1000 / PET_RARITY_ODDS[rarity]) *
			(unusual ? 100 / UNUSUAL_PET_CHANCE_PCT : 1)
	);
