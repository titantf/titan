// Shop catalogue filters <-> URL search params (shared by the server page and
// the client view, so filtered views can be shared and survive Back).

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

export const SHOP_CATEGORIES = [
	"Any",
	"Miscellaneous",
	"Passive",
	"Consumable",
	"Battle Call",
	"Death Cry",
	"Medic Cry",
	"Name Tag",
	"Limited Name Tag",
	"Signature Name Tag",
	"Chat Dye",
	"Name Dye",
	"Ubercharge Reaction",
	"Taunt Reaction",
	"Charge Reaction",
	"Emote",
	"REM",
	"Trail",
	"Dispenser Theme",
	"Weapon",
	"Trading Card",
	"Chest",
	"Battle Pass",
	"Badge",
	"Event Coin",
	"Trash",
	"Prefix Divider",
	"Hud Title",
	"Join Message",
	"Join Team Message",
	"Leave Message",
	"Death Card",
	"Spectator Tag",
	"Dead Tag",
	"Chat Bubble",
] as const;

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

/** Read filters from the page's search params (invalid values → defaults). */
export function parseShopFilters(params: SearchParams): ShopFilters {
	const category = first(params.category);
	const order = first(params.order);
	const page = Number(first(params.page));
	return {
		category: SHOP_CATEGORIES.some((c) => c === category)
			? (category as string)
			: DEFAULT_SHOP_FILTERS.category,
		order: SHOP_ORDERS.some((o) => o.value === order)
			? (order as string)
			: DEFAULT_SHOP_FILTERS.order,
		page:
			Number.isInteger(page) && page >= 1 && page <= 10_000
				? page
				: DEFAULT_SHOP_FILTERS.page,
		search: (first(params.q) ?? "").slice(0, 100),
	};
}

/** Query string for `filters`, leaving defaults out ("" when all default). */
export function shopFiltersQuery(filters: ShopFilters): string {
	const qs = new URLSearchParams();
	if (filters.category !== DEFAULT_SHOP_FILTERS.category) {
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
	return qs.toString();
}

/** Catalogue page size (legacy load_shop_items.php showed 48). */
export const SHOP_PAGE_SIZE = 48;

/**
 * Query for `GET /api/commerce/shop/items` — the same on the server page
 * (first page) and in the client view, so the server's response is the
 * client query's initial data.
 */
export const shopItemsQuery = (filters: ShopFilters) => ({
	category: filters.category,
	limit: SHOP_PAGE_SIZE,
	order: filters.order,
	page: filters.page,
	search: filters.search,
});
