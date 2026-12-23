// Item catalog (#1078) request and response schemas. The server validates and
// documents with them; web imports the inferred types.
import { z } from "zod";

import {
	CATALOG_ORDER_VALUES,
	CATALOG_OWNERS_PAGE,
	CATALOG_PAGE_MAX,
	CATALOG_PAGE_SIZE,
	CATALOG_SOURCE_IDS,
	CATALOG_TRADABLE,
	DEFAULT_CATALOG_ORDER,
} from "./item-catalog";
import { historyPlayerSchema } from "./item-history";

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
	quality: z.string().max(40).default(""),
	search: z.string().max(100).default(""),
	season: z.string().max(60).default(""),
	source: z.union([z.enum(CATALOG_SOURCE_IDS), z.literal("")]).default(""),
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
	/** "credits" (cents) or "gems" for gem-priced gift shop items. */
	currency: z.enum(["credits", "gems"]),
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
	/** Event season of the item (a seasonal chest pool), else null. */
	season: z.string().nullable(),
	/** The set the item belongs to (a trading card series), else null. */
	set: z.string().nullable(),
	slug: z.string(),
	sources: z.array(z.enum(CATALOG_SOURCE_IDS)),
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

/** One way to get an item, in plain words ("Challenge "Gold rush"", "x2"). */
export const catalogWaySchema = z.object({
	detail: z.string(),
	label: z.string(),
	source: z.enum(CATALOG_SOURCE_IDS),
});
export type CatalogWay = z.infer<typeof catalogWaySchema>;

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
	/** Copies in players' backpacks and the players who hold them. */
	circulation: z.object({ copies: z.number(), owners: z.number() }),
	item: catalogRowSchema,
	/** Other items of the same set (card series), up to a screenful. */
	setItems: z.array(catalogBriefSchema),
	/** Copies bought from the shop over the item's life. */
	sold: z.number(),
	/** The other rarities of the same base item. */
	variants: z.array(catalogBriefSchema),
	ways: z.array(catalogWaySchema),
});
export type CatalogDetail = z.infer<typeof catalogDetailSchema>;

/** GET /api/items/catalog/:ref/mine: the signed-in player's copies. */
export const catalogMineSchema = z.object({
	copies: z.number(),
	/** The copy a market listing would take first, null when none can be sold. */
	sellableId: z.string().nullable(),
});
export type CatalogMine = z.infer<typeof catalogMineSchema>;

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
