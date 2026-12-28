// Item catalog (#1078): the public database of every titan item definition at
// /items. Zod-free (client bundles import it); the response schemas are in
// ./item-catalog-schemas.

/**
 * Where an item comes from, as the catalog's Source filter offers it and in
 * the order the "How to get it" list shows it (#1622).
 */
export const CATALOG_SOURCES = [
	{ id: "shop", label: "Shop" },
	{ id: "supply", label: "Supply Store" },
	{ id: "giftShop", label: "Gift shop" },
	{ id: "battlePass", label: "Battle pass" },
	{ id: "campaign", label: "Campaigns" },
	{ id: "contract", label: "Contracts" },
	{ id: "craft", label: "Crafting" },
	{ id: "chest", label: "Chests" },
	{ id: "event", label: "Events" },
	{ id: "drop", label: "Drops" },
	{ id: "reward", label: "Rewards" },
	{ id: "title", label: "Titles" },
	{ id: "staff", label: "Given by staff" },
	{ id: "market", label: "Market" },
	{ id: "workshop", label: "Workshop" },
] as const;
export type CatalogSource = (typeof CATALOG_SOURCES)[number]["id"];
export const CATALOG_SOURCE_IDS = CATALOG_SOURCES.map(
	(s) => s.id
) as unknown as readonly [CatalogSource, ...CatalogSource[]];

export const catalogSourceLabel = (id: string): string =>
	CATALOG_SOURCES.find((s) => s.id === id)?.label ?? id;

/**
 * One way to get an item:
 * - `now`: it gives the item today;
 * - `past`: it gave the item once and no longer does;
 * - `info`: worth knowing, but not a way of its own (who made it, and the
 *   Marketplace, where a copy exists only because somebody got one before).
 */
export const CATALOG_WAY_STATES = ["now", "past", "info"] as const;
export type CatalogWayState = (typeof CATALOG_WAY_STATES)[number];

/**
 * Whether players can get an item: `now` (some way gives it today), `gone`
 * (every known way is over) or `unknown` (no source is known).
 */
export const CATALOG_ITEM_STATUSES = ["now", "gone", "unknown"] as const;
export type CatalogItemStatus = (typeof CATALOG_ITEM_STATUSES)[number];

export const CATALOG_STATUS_LABEL: Readonly<Record<CatalogItemStatus, string>> =
	{
		gone: "No longer obtainable",
		now: "Obtainable now",
		unknown: "No known source",
	};

/** Status filter: any, only obtainable now, only no longer obtainable. */
export const CATALOG_STATUS_FILTER = ["", "now", "gone"] as const;
export type CatalogStatusFilter = (typeof CATALOG_STATUS_FILTER)[number];

/** Smallest chance written as a number, in percent. */
const CHANCE_MIN = 0.01;

/** A chance in percent, in words: "25%", "1.5%", "0.04%", "under 0.01%". */
export function catalogChanceText(percent: number): string {
	if (percent < CHANCE_MIN) {
		return `under ${CHANCE_MIN}%`;
	}
	const digits = percent < 1 ? 2 : 1;
	return `${Number(percent.toFixed(digits))}%`;
}

/** Sort orders of the catalog. */
export const CATALOG_ORDERS = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
	{ label: "Best selling this week", value: "sold-week" },
	{ label: "Best selling of all time", value: "sold" },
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
