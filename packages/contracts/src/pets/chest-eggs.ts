// Pet Eggs in the plain rarity chests (#3609): how often a chest gives one in
// place of its item, and which. The opening rolls on these numbers, and the
// chest page and the docs are written from them.
import type { RandomWeaponChest } from "../random-weapons";
import type { PetEggKey } from "./eggs";

/**
 * Chests made from this moment on can give an egg. An older one keeps the odds
 * it was given with, whenever it is opened: never move this into the past.
 */
export const CHEST_EGGS_FROM = new Date("2026-12-29T00:00:00Z");

/** An egg one time in this many chests. */
export const CHEST_EGG_ONE_IN = 200;

/** The same chance in percent. */
export const CHEST_EGG_PCT = 100 / CHEST_EGG_ONE_IN;

/** Which egg it is, out of 1000, by the rarity of the chest. */
export const CHEST_EGG_WEIGHTS: Readonly<
	Record<RandomWeaponChest, Readonly<Record<PetEggKey, number>>>
> = {
	Common: {
		common: 620,
		epic: 28,
		legendary: 6,
		mythic: 1,
		rare: 95,
		uncommon: 250,
	},
	Epic: {
		common: 350,
		epic: 90,
		legendary: 24,
		mythic: 6,
		rare: 210,
		uncommon: 320,
	},
	Legendary: {
		common: 200,
		epic: 160,
		legendary: 48,
		mythic: 12,
		rare: 280,
		uncommon: 300,
	},
	Rare: {
		common: 450,
		epic: 58,
		legendary: 14,
		mythic: 3,
		rare: 165,
		uncommon: 310,
	},
	Uncommon: {
		common: 550,
		epic: 36,
		legendary: 8,
		mythic: 1,
		rare: 115,
		uncommon: 290,
	},
};
