// Death Ragdoll shop items (#1485): how a dead body looks, worn for the
// owner's own body, for the players they kill, or both
// (@hype/contracts/death-ragdolls). titan-cosmetics (ragdolls.sp) shows the
// look. The ensure job writes the items to the catalog; existing rows (and
// staff edits) stay.
import {
	DEATH_RAGDOLL_ITEM_TYPE,
	DEATH_RAGDOLL_LOOKS,
	DEATH_RAGDOLL_NAME_PREFIX,
	type DeathRagdollLook,
} from "@hype/contracts/death-ragdolls";

import { type CatalogItemDef, ensureReleasedItems } from "./released-items";

/** Legacy ids 4560 on, between the site looks (to 4512) and the gravestones (4600). */
export const RAGDOLL_FIRST_ID = 4560;

type Quality = CatalogItemDef["quality"];

/** Integer cents by quality, the prices of the other cosmetic items. */
const PRICE = {
	Common: 2999,
	Epic: 14_999,
	Legendary: 49_999,
	Rare: 9999,
	Uncommon: 4999,
} as const satisfies Partial<Record<Quality, number>>;

/** [quality, look, what the body does]. Add new rows at the end: the row number is the legacy id. */
const LOOKS: readonly [
	quality: keyof typeof PRICE,
	look: DeathRagdollLook,
	does: string,
][] = [
	["Common", "Burning", "The body goes up in flames"],
	["Common", "Gibs", "The body is blown to pieces"],
	["Uncommon", "Electrocuted", "Sparks run over the body"],
	["Uncommon", "Launch", "The body flies high into the air"],
	["Uncommon", "Decapitated", "The head comes off"],
	["Rare", "Ash", "The body burns away to ash"],
	["Rare", "Dissolve", "The body dissolves in a Cow Mangler's glow"],
	["Rare", "Shatter", "The body falls apart and its pieces dissolve"],
	["Epic", "Ice", "The body freezes into a statue of ice"],
	["Legendary", "Gold", "The body turns into a golden statue"],
	["Legendary", "Random", "Every body gets another look of the set"],
];

export const RAGDOLL_ITEMS: readonly CatalogItemDef[] = LOOKS.map(
	([quality, look, does], row): CatalogItemDef => ({
		description: `${does}. Equip it for your own body when you die, for the players you kill, or both.`,
		function: look,
		image: `art/items/ragdoll-${look.toLowerCase()}.webp`,
		legacyId: RAGDOLL_FIRST_ID + row,
		name: `${DEATH_RAGDOLL_NAME_PREFIX}${DEATH_RAGDOLL_LOOKS[look]}`,
		price: PRICE[quality],
		quality,
		type: DEATH_RAGDOLL_ITEM_TYPE,
	})
);

/** Adds the death ragdolls the catalog is missing. */
export const ensureRagdollItems = (
	items: readonly CatalogItemDef[] = RAGDOLL_ITEMS
): Promise<number> => ensureReleasedItems(items);
