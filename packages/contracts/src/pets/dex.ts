// The Petdex (#3608): every species once, with its page and the day it came.
// Its number and a link to its page are in ./picture. Also the answers of
// /api/pets/dex*, whose schemas are in ./dex-schemas.
//
// Pure, no zod: web and native import this file.
import type { PlayerRef } from "../stats";
import type { OwnPet } from "./api";
import type { PetRarity } from "./genes";
import { petSlug } from "./picture";
import { EGG_SPECIES, type PetSpecies } from "./species";

const BY_SLUG: ReadonlyMap<string, PetSpecies> = new Map(
	EGG_SPECIES.map((species) => [petSlug(species.name), species])
);

/** The species a page or an API path names, or null. */
export const petSpeciesBySlug = (slug: string): PetSpecies | null =>
	BY_SLUG.get(slug) ?? null;

/**
 * When species were added, the newest last: their first and last number in
 * pets.cfg and the UTC day. Add a line with new species (dex.test.ts asks for
 * it); one without a line is new, without a date.
 */
const PET_BATCHES: readonly { day: string; first: number; last: number }[] = [
	{ day: "2026-12-17", first: 1, last: 137 },
	{ day: "2026-12-23", first: 138, last: 161 },
];

/** The day a species was added ("2026-12-23"), or null when no line has it. */
export const petAddedOn = (id: number): string | null =>
	PET_BATCHES.find(({ first, last }) => id >= first && id <= last)?.day ?? null;

const NEWEST_DAY = PET_BATCHES.at(-1)?.day ?? null;

/** Whether a species came with the newest ones. */
export function petIsNew(id: number): boolean {
	const day = petAddedOn(id);
	return day === null || day === NEWEST_DAY;
}

/** How many pets of one rarity there are. */
export interface PetRarityCount {
	count: number;
	rarity: PetRarity;
}

/** What players have of a species: in their inventories, away and on the Market. */
export interface PetDexNumbers {
	/** Pets there are. */
	exist: number;
	/** Its number in pets.cfg. */
	id: number;
	/** Players with at least one. */
	owners: number;
	/** The rarities there is a pet of, rarest last. */
	rarities: PetRarityCount[];
}

/** `GET /api/pets/dex`: the numbers of every species somebody has. */
export interface PetDexResponse {
	/** ISO time they were counted; null before the first count. */
	computedAt: string | null;
	species: PetDexNumbers[];
}

/** The copies of one rarity for sale on the Market. */
export interface PetDexSale {
	/** Its item: /market/<itemId>. */
	itemId: string;
	listed: number;
	/** The lowest price, in credits. */
	lowest: number;
	rarity: PetRarity;
}

/** `GET /api/pets/dex/:slug`: one species. */
export interface PetDexSpeciesResponse extends PetDexNumbers {
	/** ISO time the numbers were counted; null before the first count. */
	computedAt: string | null;
	/**
	 * Who had the first one, and when (ISO); `player` is null when they hide
	 * their profile or inventory. Null when nobody had one yet.
	 */
	first: { at: string; player: PlayerRef | null } | null;
	/** Rarest last. */
	forSale: PetDexSale[];
	/** Where one was last seen without an owner (#3610), the latest first. */
	seen: { at: string; map: string }[];
}

/** Most places of `seen`. */
export const PET_DEX_SEEN_MAX = 5;

/** Most of their own pets of one species a player is shown on its page. */
export const PET_DEX_MINE_MAX = 100;

/** `GET /api/pets/dex/:slug/mine`: the viewer's own pets of the species. */
export interface PetDexMineResponse {
	/** The highest level first, at most PET_DEX_MINE_MAX. */
	pets: OwnPet[];
	total: number;
}
