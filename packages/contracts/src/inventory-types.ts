// Every item type a player can own: the inventory's type filter on the site,
// in the API and in the server's own lists all read it (#1547). The shop's
// categories (./shop-categories) come first, since anything sold can be
// owned; the rest is what players get without buying it.
//
// A new item type is one new entry: in SHOP_CATEGORIES when it can be sold,
// otherwise here. inventory-types.test.ts fails until it is in one of them.
import { BOUNTY_HEAD_ITEM_TYPE } from "./bounty-head-item";
import { SHOP_ITEM_CATEGORIES } from "./shop-categories";

/** Types that are earned, crafted or granted, never sold. */
const UNSOLD_TYPES = [
	"Chemistry Set",
	"Crafting Material",
	"Display",
	"Other",
] as const;

/** `MEDAL_ITEM_TYPE`; written out to keep the medal list out of page bundles. */
const MEDAL = "Medal";

export const INVENTORY_ITEM_TYPES: readonly string[] = [
	// Medals and bounty heads are trophies like badges and sit right after them.
	...SHOP_ITEM_CATEGORIES.flatMap((type) =>
		type === "Badge" ? [type, MEDAL, BOUNTY_HEAD_ITEM_TYPE] : [type]
	),
	...UNSOLD_TYPES,
];
