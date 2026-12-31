/**
 * Featured items (#1430, #1613): the items a player shows in the Featured
 * Items card of their profile. Any item they have can be picked, trophies too:
 * a bounty head (#52) is picked as the one copy it is, every other item as its
 * definition.
 *
 *   GET /api/me/featured-items                       → FeaturedItemsSettings
 *   PUT /api/me/featured-items  { items: [...ids] }  → FeaturedItemsSettings
 *
 * Only the choice (item ids, in order) is saved. An item the player no longer
 * has is not shown. No choice is the automatic set: their badges and their
 * items of Mythic rarity or above (the crafted rarities and Titanium are among
 * them), the rarest first.
 */
import type { ItemCopyView } from "./item-copy";
import { ITEM_QUALITIES, normalizeQuality } from "./items";

export const FEATURED_ITEMS_PATH = "/api/me/featured-items";

/** Most items a player can pick. */
export const FEATURED_ITEMS_MAX = 12;
/** Most items the automatic set shows. */
export const FEATURED_ITEMS_AUTO = 48;

/** The rarities of the automatic set: Mythic and every one above it. */
export const FEATURED_ITEM_QUALITIES: readonly string[] = ITEM_QUALITIES.slice(
	ITEM_QUALITIES.indexOf("Mythic")
);
/** Item types in the automatic set whatever their rarity. */
export const FEATURED_ITEM_TYPES: readonly string[] = ["Badge"];

/**
 * The item, with what the shown copy has (#1621): for a definition, the copy
 * the player would wear.
 */
export interface FeaturedItem extends ItemCopyView {
	/** Inventory id of the shown copy: sent to its owner only (#5084). */
	copyId?: string;
	/** Colour and text of a text item, drawn on its picture. */
	function?: string;
	/** What is saved: the item's definition, or the copy of a bounty head. */
	id: string;
	image: string;
	/** The definition, where `id` is a copy. */
	itemId?: string;
	name: string;
	quality: string;
	type: string;
}

export interface FeaturedItemsSettings {
	/** Every item you have, the rarest first. */
	choices: FeaturedItem[];
	/** Your choice in order, less what you no longer have; empty: automatic. */
	items: string[];
	/** What your profile shows now. */
	shown: FeaturedItem[];
}

const rank = (item: { quality: string }): number => {
	const quality = normalizeQuality(item.quality);
	return quality ? ITEM_QUALITIES.indexOf(quality) : -1;
};

/** The rarest first; items of one rarity keep their order. */
export const rarestFirst = <T extends { quality: string }>(
	items: readonly T[]
): T[] => [...items].sort((a, b) => rank(b) - rank(a));

/** The picked items the player still has, in the picked order, 12 at most. */
export function pickedItems(
	owned: readonly FeaturedItem[],
	saved: readonly string[] | null | undefined
): FeaturedItem[] {
	const byId = new Map(owned.map((item) => [item.id, item]));
	return (saved ?? [])
		.flatMap((id) => byId.get(id) ?? [])
		.slice(0, FEATURED_ITEMS_MAX);
}

/**
 * What the card shows: the choice, or the rarest of `automatic` (the items the
 * automatic set is made of) when there is none.
 */
export function featuredItemsShown(
	owned: readonly FeaturedItem[],
	saved: readonly string[] | null | undefined,
	automatic: readonly FeaturedItem[] = owned
): FeaturedItem[] {
	const picked = pickedItems(owned, saved);
	return picked.length > 0
		? picked
		: rarestFirst(automatic).slice(0, FEATURED_ITEMS_AUTO);
}
