/**
 * Featured items (#1430): the items a player shows in the Featured Items card
 * of their profile. Any badge can be featured, and any item of Mythic rarity
 * or above: the crafted rarities (Holy, Divine, Grand, Sacred) and Titanium
 * are among them.
 *
 *   GET /api/me/featured-items                       → FeaturedItemsSettings
 *   PUT /api/me/featured-items  { items: [...ids] }  → FeaturedItemsSettings
 *
 * Only the choice (item ids, in order) is saved. An item the player no longer
 * has is not shown. No choice is the automatic set: the rarest first.
 */
import { ITEM_QUALITIES, normalizeQuality } from "./items";

export const FEATURED_ITEMS_PATH = "/api/me/featured-items";

/** Most items a player can pick. */
export const FEATURED_ITEMS_MAX = 24;
/** Most items the automatic set shows. */
export const FEATURED_ITEMS_AUTO = 48;

/** Mythic and every rarity above it. */
export const FEATURED_ITEM_QUALITIES: readonly string[] = ITEM_QUALITIES.slice(
	ITEM_QUALITIES.indexOf("Mythic")
);
/** Item types that can be featured whatever their rarity. */
export const FEATURED_ITEM_TYPES: readonly string[] = ["Badge"];

export interface FeaturedItem {
	id: string;
	image: string;
	name: string;
	quality: string;
	type: string;
}

export interface FeaturedItemsSettings {
	/** Every item you have that can be featured, the rarest first. */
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

/** The picked items the player still has, in the picked order. */
export function pickedItems(
	owned: readonly FeaturedItem[],
	saved: readonly string[] | null | undefined
): FeaturedItem[] {
	const byId = new Map(owned.map((item) => [item.id, item]));
	return (saved ?? []).flatMap((id) => byId.get(id) ?? []);
}

/** What the card shows: the choice, or the rarest items when there is none. */
export function featuredItemsShown(
	owned: readonly FeaturedItem[],
	saved: readonly string[] | null | undefined
): FeaturedItem[] {
	const picked = pickedItems(owned, saved);
	return picked.length > 0
		? picked
		: rarestFirst(owned).slice(0, FEATURED_ITEMS_AUTO);
}
