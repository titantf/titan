import { SITE_SHELF_HREF } from "@/components/commerce/shop-filters";
import { INVENTORY_PAGES } from "@/config/inventory-pages";
import { LOADOUT_PAGES } from "@/config/loadout-pages";

import { type AddressRule, pageByKey } from "./rule";

const HOME = LOADOUT_PAGES.titan.path;

/** A slot with an item in it (`primary=18-k3-w2`), as every loadout link has. */
const SLOT = /^(?:primary|secondary|melee|pda2|cosmetic[1-3]|taunt[2-8]?)$/;
const ITEM = /^\d{1,7}(?:-|$)/;

const namesItems = (query: URLSearchParams) =>
	query.get("bare") === "1" ||
	[...query].some(([key, value]) => SLOT.test(key) && ITEM.test(value));

/** Where the Builder (gone with #2031) had this: a saved loadout and one
 * written in the link have a page of their own, the rest is the Loadout. */
function builderOf(query: URLSearchParams, view: string | null): string {
	if (view === "mine") {
		return `${HOME}?loadouts=mine`;
	}
	if (view === "browse") {
		const cls = query.get("cls");
		const at = cls ? `c=${encodeURIComponent(cls)}&` : "";
		return `${HOME}?${at}loadouts=browse`;
	}
	const slug = query.get("l");
	if (slug) {
		return `/loadout/shared/${encodeURIComponent(slug)}`;
	}
	return namesItems(query) ? "/loadout/shared" : HOME;
}

/** The part of the Loadout `?tab=` opened; a value it never had was the first part. */
function partOf(query: URLSearchParams): string {
	const tab = query.get("tab");
	if (tab === "site") {
		return LOADOUT_PAGES.site.path;
	}
	// The Cosmetics part is gone: the Shop sells what it had (#1944).
	if (tab === "cosmetics") {
		return SITE_SHELF_HREF;
	}
	return tab === "tf2" ? builderOf(query, query.get("view")) : HOME;
}

const BUILDER_KEYS = ["view", "l", "cls", "sort"] as const;
const BUILDER = /^\/loadout\/(?:builder|tf2)(?:\/(mine|browse))?$/;
const COSMETICS = /^\/(?:loadout\/cosmetics|wardrobe)$/;

/** Old addresses (#1637) of the Loadout, its Builder and the inventory. */
export const LOADOUT_ADDRESSES: readonly AddressRule[] = [
	{
		from: HOME,
		keys: ["tab", ...BUILDER_KEYS],
		to: (query) => (query.has("tab") ? partOf(query) : null),
	},
	{
		from: BUILDER,
		keys: BUILDER_KEYS,
		to: (query, pathname) =>
			builderOf(query, BUILDER.exec(pathname)?.[1] ?? query.get("view")),
	},
	{
		from: COSMETICS,
		keys: [],
		to: () => SITE_SHELF_HREF,
	},
	pageByKey(INVENTORY_PAGES.inspect.path, "mode", {
		delete: INVENTORY_PAGES.delete.path,
		favourite: INVENTORY_PAGES.favourite.path,
		group: INVENTORY_PAGES.group.path,
		sell: INVENTORY_PAGES.sell.path,
	}),
];
