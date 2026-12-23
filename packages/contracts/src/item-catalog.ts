// Item catalog (#1078): the public database of every titan item definition at
// /items. Zod-free (client bundles import it); the response schemas are in
// ./item-catalog-schemas.

/** Where an item comes from, as the catalog's Source filter offers it. */
export const CATALOG_SOURCES = [
	{ id: "shop", label: "Shop" },
	{ id: "giftShop", label: "Gift shop" },
	{ id: "chest", label: "Chests" },
	{ id: "drop", label: "Drops" },
	{ id: "reward", label: "Rewards" },
	{ id: "craft", label: "Crafting" },
	{ id: "event", label: "Events" },
	{ id: "title", label: "Titles" },
	{ id: "retired", label: "Retired" },
] as const;
export type CatalogSource = (typeof CATALOG_SOURCES)[number]["id"];
export const CATALOG_SOURCE_IDS = CATALOG_SOURCES.map(
	(s) => s.id
) as unknown as readonly [CatalogSource, ...CatalogSource[]];

export const catalogSourceLabel = (id: string): string =>
	CATALOG_SOURCES.find((s) => s.id === id)?.label ?? id;

/** Sort orders of the catalog. */
export const CATALOG_ORDERS = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
	{ label: "Name (A–Z)", value: "name" },
	{ label: "Highest rarity", value: "rarity" },
	{ label: "Lowest rarity", value: "rarity-asc" },
	{ label: "Highest price", value: "price" },
	{ label: "Lowest price", value: "price-asc" },
] as const;
export type CatalogOrder = (typeof CATALOG_ORDERS)[number]["value"];
export const CATALOG_ORDER_VALUES = CATALOG_ORDERS.map(
	(o) => o.value
) as unknown as readonly [CatalogOrder, ...CatalogOrder[]];
export const DEFAULT_CATALOG_ORDER: CatalogOrder = "newest";

/** Tradable filter: any, only tradable, only not tradable. */
export const CATALOG_TRADABLE = ["", "yes", "no"] as const;
export type CatalogTradable = (typeof CATALOG_TRADABLE)[number];

export const CATALOG_PAGE_SIZE = 48;
export const CATALOG_PAGE_MAX = 100;
/** Owners a page of the item page's list shows. */
export const CATALOG_OWNERS_PAGE = 20;

const NON_WORD = /[^a-z0-9]+/g;
const EDGE_DASH = /^-+|-+$/g;
const SLUG_REF = /^([a-f0-9]{24}|\d{1,9})(?:-|$)/i;

/** "Golden Frying Pan!" → "golden-frying-pan" (at most 60 characters). */
export const catalogSlugWords = (name: string): string =>
	name
		.toLowerCase()
		.normalize("NFKD")
		.replace(NON_WORD, "-")
		.replace(EDGE_DASH, "")
		.slice(0, 60)
		.replace(EDGE_DASH, "");

/**
 * The slug of an item's catalog page: its id (the legacy number when it has
 * one, else the definition id) and its name, "3201-the-scout".
 */
export function catalogSlug(item: {
	id: string;
	legacyId?: number | null;
	name: string;
}): string {
	const ref =
		typeof item.legacyId === "number" ? String(item.legacyId) : item.id;
	const words = catalogSlugWords(item.name);
	return words ? `${ref}-${words}` : ref;
}

/** The catalog page of an item. The one place that builds this URL. */
export const catalogHref = (item: {
	id: string;
	legacyId?: number | null;
	name: string;
}): string => `/items/${catalogSlug(item)}`;

/** The item ref (definition id or legacy number) a slug starts with, or null. */
export function catalogSlugRef(slug: string): string | null {
	const match = SLUG_REF.exec(slug.trim());
	return match?.[1] ? match[1].toLowerCase() : null;
}

/** Event seasons of the seasonal chests' fixed item pools, by chest function. */
export const SEASONAL_CHEST_SEASONS: Readonly<Record<string, string>> = {
	Chest_BreakTheSafe2017: "Break the Safe 2017",
	Chest_Halloween2017: "Halloween 2017",
	Chest_Mystery2018: "Mystery 2018",
	Chest_Summer2017: "Summer 2017",
	Chest_Winter2017_Naughty: "Winter 2017",
	Chest_Winter2017_Nice: "Winter 2017",
	Chest_Winter2018_Naughty: "Winter 2018",
	Chest_Winter2018_Nice: "Winter 2018",
};
