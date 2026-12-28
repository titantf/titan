// The kinds of pet egg (#2001). The Pet Egg the shop sells is the first one
// (#1608): it has no function and keeps the odds it was sold with. The six
// rarities are found while playing (./egg-drops) or in chests (./chest-eggs),
// never sold, and name themselves by their item's function. What each can give is in ./egg-pools.
//
// Small on purpose: every page with an item tile loads this file, so the list
// of species is not in it.
import { PET_EGG_ITEM_TYPE } from "../pets";
import type { PetRarity } from "./genes";

/** The eggs players find, the plainest first. Keys never change. */
export const PET_EGG_KEYS = [
	"common",
	"uncommon",
	"rare",
	"epic",
	"legendary",
	"mythic",
] as const;
export type PetEggKey = (typeof PET_EGG_KEYS)[number];

/** The rarity of the egg itself: the quality of its item. */
export const PET_EGG_RARITY: Readonly<Record<PetEggKey, PetRarity>> = {
	common: "Common",
	epic: "Epic",
	legendary: "Legendary",
	mythic: "Mythic",
	rare: "Rare",
	uncommon: "Uncommon",
};

const FUNCTION_PREFIX = "PetEgg_";

/** The `function` of an egg's catalogue item. */
export const petEggFunction = (key: PetEggKey): string =>
	`${FUNCTION_PREFIX}${key}`;

/** The egg an item `function` stands for; null for the one the shop sells. */
export function petEggOf(fn: string | null | undefined): PetEggKey | null {
	const text = (fn ?? "").trim();
	return PET_EGG_KEYS.find((key) => petEggFunction(key) === text) ?? null;
}

export const petEggName = (key: PetEggKey): string =>
	`${PET_EGG_RARITY[key]} Pet Egg`;

/** Its picture, below the site's public folder. */
export const petEggImage = (key: PetEggKey): string =>
	`art/items/pet-egg-${key}.webp`;

/** The picture of the egg the shop sells. */
export const SHOP_EGG_IMAGE = "art/items/pet-egg.webp";

/** What a public item view may say about an egg: which of them it is. */
export function publicEggFunction(item: {
	function?: string | null;
	type?: string | null;
}): string | null {
	const key = item.type === PET_EGG_ITEM_TYPE ? petEggOf(item.function) : null;
	return key && petEggFunction(key);
}
