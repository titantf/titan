// Item catalog (#1078) request and response schemas. The server validates and
// documents with them; web imports the inferred types.
import { z } from "zod";

import { saleRulesSchema } from "./commerce";
import {
	CATALOG_ITEM_STATUSES,
	CATALOG_ORDER_VALUES,
	CATALOG_OWNERS_PAGE,
	CATALOG_PAGE_MAX,
	CATALOG_PAGE_SIZE,
	CATALOG_SOURCE_IDS,
	CATALOG_STATUS_FILTER,
	CATALOG_TRADABLE,
	CATALOG_WAY_STATES,
	DEFAULT_CATALOG_ORDER,
} from "./item-catalog";
import { historyPlayerSchema } from "./item-history";
import { itemCirculationSchema, itemSalesSchema } from "./item-sales";
import { SHOP_CURRENCIES } from "./shop-currency";

/** GET /api/items/catalog query. Empty strings mean "any". */
export const catalogQuerySchema = z.object({
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(CATALOG_PAGE_MAX)
		.default(CATALOG_PAGE_SIZE),
	order: z.enum(CATALOG_ORDER_VALUES).default(DEFAULT_CATALOG_ORDER),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
	/** "yes" lists the pets too; they are left out else (the Petdex, #3608). */
	pets: z.enum(["yes"]).optional(),
	quality: z.string().max(40).default(""),
	search: z.string().max(100).default(""),
	season: z.string().max(60).default(""),
	source: z.union([z.enum(CATALOG_SOURCE_IDS), z.literal("")]).default(""),
	/** Obtainable now, or no longer obtainable (#1622). */
	status: z.enum(CATALOG_STATUS_FILTER).default(""),
	tradable: z.enum(CATALOG_TRADABLE).default(""),
	type: z.string().max(60).default(""),
});
export type CatalogQuery = z.infer<typeof catalogQuerySchema>;

const marketSchema = z.object({
	/** Active market listings. */
	listed: z.number(),
	/** Lowest active listing price (credits, cents), null when none is listed. */
	lowest: z.number().nullable(),
});

/** One item definition as the catalog lists it. */
export const catalogItemSchema = z.object({
	/** `name` with its colour codes, when it has any (#1534, colour-codes). */
	colouredName: z.string().optional(),
	/** "credits" (cents) or "gems" for gem-priced gift shop items. */
	currency: z.enum(SHOP_CURRENCIES),
	description: z.string(),
	/** A text item's `#RRGGBB|text` (item-effects), else null. */
	effect: z.string().nullable(),
	featured: z.boolean(),
	giftable: z.boolean(),
	id: z.string(),
	image: z.string(),
	legacyId: z.number().nullable(),
	levelRange: z.object({ max: z.number(), min: z.number() }).nullable(),
	marketable: z.boolean(),
	name: z.string(),
	parentId: z.string().nullable(),
	previewable: z.boolean(),
	price: z.number(),
	quality: z.string(),
	/** Retired by staff: out of the shop and drops; owned copies keep working. */
	retired: z.boolean(),
	sale: z.number(),
	salePrice: z.number(),
	saleRules: saleRulesSchema.optional(),
	/** Event season of the item (a seasonal chest pool), else null. */
	season: z.string().nullable(),
	/** The set the item belongs to (a trading card series), else null. */
	set: z.string().nullable(),
	slug: z.string(),
	/** The shop that sells the item now, null when none does. */
	soldIn: z.enum(["shop", "giftShop"]).nullable(),
	/** Every source of the item, past ones too. */
	sources: z.array(z.enum(CATALOG_SOURCE_IDS)),
	/** Whether players can get it now, in the past, or no source is known. */
	status: z.enum(CATALOG_ITEM_STATUSES),
	tradable: z.boolean(),
	type: z.string(),
	typeExplanation: z.string().nullable(),
});
export type CatalogItem = z.infer<typeof catalogItemSchema>;

/** A catalog row with its market numbers (only the page's rows read them). */
export const catalogRowSchema = catalogItemSchema.extend({
	market: marketSchema,
});
export type CatalogRow = z.infer<typeof catalogRowSchema>;

/** The values the filters can offer (only ones some item has). */
export const catalogFacetsSchema = z.object({
	qualities: z.array(z.string()),
	seasons: z.array(z.string()),
	types: z.array(z.string()),
});
export type CatalogFacets = z.infer<typeof catalogFacetsSchema>;

export const catalogPageSchema = z.object({
	facets: catalogFacetsSchema,
	items: z.array(catalogRowSchema),
	limit: z.number(),
	page: z.number(),
	pages: z.number(),
	total: z.number(),
});
export type CatalogPage = z.infer<typeof catalogPageSchema>;

/**
 * One way to get an item, or one it once had (#1622): "Tier 12 of the Killing
 * Camp Battle Pass", or "Was tier 12 of the Killing Camp Battle Pass".
 */
export const catalogWaySchema = z.object({
	/** Chance of the item in percent (an opened chest), else null. */
	chance: z.number().nullable(),
	/** What else to know ("x2", "Random item"), or "". */
	detail: z.string(),
	/** The page of this way on the site, null when it has none. */
	href: z.string().nullable(),
	label: z.string(),
	/** What it costs there: credits in cents, or gems. Null when not sold. */
	price: z
		.object({ amount: z.number(), currency: z.enum(SHOP_CURRENCIES) })
		.nullable(),
	source: z.enum(CATALOG_SOURCE_IDS),
	state: z.enum(CATALOG_WAY_STATES),
});
export type CatalogWay = z.infer<typeof catalogWaySchema>;

/** How to get an item in one line, for the item popover. */
export const howToGetSchema = z.object({
	/** Further ways the item's catalog page lists. */
	more: z.number().int(),
	status: z.enum(CATALOG_ITEM_STATUSES),
	/** The best way now, or how it was given out; null when none is known. */
	way: catalogWaySchema.nullable(),
});
export type HowToGet = z.infer<typeof howToGetSchema>;

/** A related item (same rarity family or the same set). */
export const catalogBriefSchema = z.object({
	id: z.string(),
	image: z.string(),
	name: z.string(),
	quality: z.string(),
	slug: z.string(),
	type: z.string(),
});
export type CatalogBrief = z.infer<typeof catalogBriefSchema>;

export const catalogDetailSchema = z.object({
	/** A chest that can be opened: its page lists what is inside (#1838). */
	chest: z.boolean(),
	circulation: itemCirculationSchema,
	/** The Collection Book has a place for it (#6477). */
	inBook: z.boolean(),
	item: catalogRowSchema,
	/** Sold in the shop and between players (#1631). */
	sales: itemSalesSchema,
	/** Other items of the same set (card series), up to a screenful. */
	setItems: z.array(catalogBriefSchema),
	/** The other rarities of the same base item. */
	variants: z.array(catalogBriefSchema),
	/** How to get it: ways that work now, then past ones, then the rest. */
	ways: z.array(catalogWaySchema),
});
export type CatalogDetail = z.infer<typeof catalogDetailSchema>;

/** GET /api/items/catalog/:ref/mine: the signed-in player's copies. */
export const catalogMineSchema = z.object({
	copies: z.number(),
	/**
	 * The copy to open, use or look at first (#2030), and what one press does
	 * with it on the site: null for an item with no such action. No copy when
	 * each is a wrapped present or broken.
	 */
	copy: z
		.object({
			action: z.enum(["open", "open-fragment", "use"]).nullable(),
			id: z.string(),
		})
		.nullable(),
	/** The copy a market listing would take first, null when none can be sold. */
	sellableId: z.string().nullable(),
});
export type CatalogMine = z.infer<typeof catalogMineSchema>;

/** GET /api/items/catalog/:ref/mine query. */
export const catalogMineQuerySchema = z.object({
	/** Only this copy: `copy` is it, or null when the player cannot use it. */
	copy: z
		.string()
		.regex(/^[a-f0-9]{24}$/i, "Invalid item")
		.optional(),
});
export type CatalogMineQuery = z.infer<typeof catalogMineQuerySchema>;

/** GET /api/items/catalog/:ref/owners query. */
export const catalogOwnersQuerySchema = z.object({
	limit: z.coerce.number().int().min(1).max(100).default(CATALOG_OWNERS_PAGE),
	page: z.coerce.number().int().min(1).max(10_000).default(1),
});
export type CatalogOwnersQuery = z.infer<typeof catalogOwnersQuerySchema>;

/**
 * Who owns an item, most copies first. Players with a private inventory or
 * profile count in `copies` and `owners` only: they are never in `items`.
 */
export const catalogOwnersSchema = z.object({
	/** Copies in every backpack, private ones too. */
	copies: z.number(),
	items: z.array(z.object({ copies: z.number(), player: historyPlayerSchema })),
	limit: z.number(),
	/** Every player who holds a copy, private ones too. */
	owners: z.number(),
	page: z.number(),
	pages: z.number(),
	/** The players the list can name. */
	total: z.number(),
});
export type CatalogOwners = z.infer<typeof catalogOwnersSchema>;
