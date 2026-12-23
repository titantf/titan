// Shop catalogue filters <-> URL search params (shared by the server page and
// the client view, so filtered views can be shared and survive Back).
import { storedItemType } from "@hype/contracts/item-type-names";
import { SHOP_CATEGORIES } from "@hype/contracts/shop-categories";
import {
	SITE_ITEM_KINDS,
	SITE_ITEM_TYPE,
	type SiteItemKind,
	siteItemLegacyId,
} from "@hype/contracts/site-items";

export const SHOP_ORDERS = [
	{ label: "Name (A–Z)", value: "1" },
	{ label: "Name (Z–A)", value: "2" },
	{ label: "Newest first", value: "3" },
	{ label: "Oldest first", value: "4" },
	{ label: "Highest price", value: "5" },
	{ label: "Lowest price", value: "6" },
	{ label: "Highest rarity", value: "7" },
	{ label: "Lowest rarity", value: "8" },
] as const;

/**
 * The shop's category of site looks (#933): the Flair and Wardrobe items a
 * player wears on the website, ordinary shop items since #1335.
 */
export const SITE_LOOK_CATEGORY: string = SITE_ITEM_TYPE;

/** The kind chip of the Titan+ perks, which are not sold one by one. */
export const PLUS_KIND = "plus";

const isCategory = (c: string | undefined): c is string =>
	SHOP_CATEGORIES.some((s) => s === c);

/** The shop category a URL names; "Site look" is the name before #1335. */
function categoryParam(raw: string | undefined): string | undefined {
	if (raw === undefined) {
		return raw;
	}
	return raw.toLowerCase() === SITE_LOOK_CATEGORY.toLowerCase()
		? SITE_LOOK_CATEGORY
		: storedItemType(raw);
}

/**
 * True when the view lists database items (`GET /api/commerce/shop/items`):
 * always, except for the Titan+ perks of the Site Look category.
 */
export const listsCatalogue = (
	filters: Pick<ShopFilters, "category">,
	kind: string | null = null
) => !(filters.category === SITE_LOOK_CATEGORY && kind === PLUS_KIND);

/**
 * The shop entry of one site look item (`flair:hat-party`,
 * `wardrobe:taunt-kazotsky`): the Site Look items with that one open. The
 * Loadout's locked tiles link here.
 */
export const siteShopHref = (ref: string): string =>
	`/shop?${new URLSearchParams({ category: SITE_LOOK_CATEGORY, look: ref })}`;

/** The Site Look category itself. */
const SHELF_QUERY = new URLSearchParams({ category: SITE_LOOK_CATEGORY });
export const SITE_SHELF_HREF = `/shop?${SHELF_QUERY}`;

export interface ShopFilters {
	category: string;
	order: string;
	page: number;
	search: string;
}

export const DEFAULT_SHOP_FILTERS: ShopFilters = {
	category: "Consumable",
	order: "1",
	page: 1,
	search: "",
};

type SearchParams = Record<string, string | string[] | undefined>;

const first = (v: string | string[] | undefined) =>
	Array.isArray(v) ? v[0] : v;

/** The site look item a shop URL opens (`?look=`), or null. */
export const lookParam = (params: SearchParams): string | null =>
	first(params.look)?.slice(0, 80) || null;

/**
 * The shop item a `look` names, as the item dialog and its API take it (the
 * legacy item id), or null: a Titan+ perk, or nothing sold.
 */
export function lookItemId(look: string | null): string | null {
	const [source, id = ""] = look?.split(":") ?? [];
	const legacyId =
		source === "flair" || source === "wardrobe"
			? siteItemLegacyId({ id, source })
			: null;
	return legacyId === null ? null : String(legacyId);
}

/** The kind of Site Look shown (`?kind=hat`, #933), or null for all. */
export function kindParam(params: SearchParams): string | null {
	const kind = first(params.kind);
	const known = kind === PLUS_KIND || SITE_ITEM_KINDS.some((k) => k === kind);
	return kind && known ? kind : null;
}

/** Whether the URL names a shop category (`?category=Consumable`). */
export const namesCategory = (params: SearchParams): boolean =>
	isCategory(categoryParam(first(params.category)));

/** Every search param that opens /shop on the catalogue. */
const CATALOGUE_PARAMS = [
	"category",
	"q",
	"order",
	"page",
	"look",
	"kind",
	"item",
];

/**
 * Whether /shop opens on its front page (#1423): only a plain link does. A
 * link to a category, a search, a sort, a page or an item opens on the grid.
 */
export const isFrontPage = (params: SearchParams): boolean =>
	!CATALOGUE_PARAMS.some((name) => first(params[name]));

/** Read filters from the page's search params (invalid values → defaults). */
export function parseShopFilters(params: SearchParams): ShopFilters {
	// "?category=Battle Cry" (the name players see) means "Battle Call".
	const raw = first(params.category);
	const category = categoryParam(raw);
	const order = first(params.order);
	const page = Number(first(params.page));
	const search = (first(params.q) ?? "").slice(0, 100);
	let fallback = impliedCategory(search);
	if (lookParam(params)) {
		fallback = SITE_LOOK_CATEGORY;
	}
	return {
		category: isCategory(category) ? category : fallback,
		order: SHOP_ORDERS.some((o) => o.value === order)
			? (order as string)
			: DEFAULT_SHOP_FILTERS.order,
		page:
			Number.isInteger(page) && page >= 1 && page <= 10_000
				? page
				: DEFAULT_SHOP_FILTERS.page,
		search,
	};
}

/**
 * The category a URL without one means: a search looks through every
 * category (#646: a new item must be found by name from the shop's first
 * view); browsing without a search opens on the default.
 */
export function impliedCategory(search: string): string {
	return search ? "Any" : DEFAULT_SHOP_FILTERS.category;
}

/**
 * Query string for `filters`, leaving defaults out ("" when all default),
 * the open site look item (`look`) when there is one, and the kind of Site
 * Look shown (`kind`, only in that category). A `chosen` category is always
 * written: plain /shop is the front page, so the default one needs its name.
 */
export function shopFiltersQuery(
	filters: ShopFilters,
	look: string | null = null,
	kind: string | null = null,
	chosen = false
): string {
	const qs = new URLSearchParams();
	if (chosen || filters.category !== impliedCategory(filters.search)) {
		qs.set("category", filters.category);
	}
	if (filters.search) {
		qs.set("q", filters.search);
	}
	if (filters.order !== DEFAULT_SHOP_FILTERS.order) {
		qs.set("order", filters.order);
	}
	if (filters.page !== 1) {
		qs.set("page", String(filters.page));
	}
	if (look) {
		qs.set("look", look);
	}
	if (kind && filters.category === SITE_LOOK_CATEGORY) {
		qs.set("kind", kind);
	}
	return qs.toString();
}

/** Catalogue page size (legacy load_shop_items.php showed 48). */
export const SHOP_PAGE_SIZE = 48;

/**
 * Query for `GET /api/commerce/shop/items` — the same on the server page
 * (first page) and in the client view, so the server's response is the
 * client query's initial data.
 */
export const shopItemsQuery = (
	filters: ShopFilters,
	kind: string | null = null
) => ({
	category: filters.category,
	...(kind && filters.category === SITE_LOOK_CATEGORY
		? { kind: kind as SiteItemKind }
		: {}),
	limit: SHOP_PAGE_SIZE,
	order: filters.order,
	page: filters.page,
	search: filters.search,
});
