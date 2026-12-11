// The Marketplace list (/api/market/browse) and what is moving right now
// (/api/market/pulse): request and response shapes shared by the server and
// the clients. Both routes only read. Money is integer cents everywhere,
// also in the price filters.
import { z } from "zod";

import { marketItemSchema } from "./market";
import {
	BROWSE_DEFAULT_SORT,
	BROWSE_MAX_LIMIT,
	BROWSE_MAX_PRICE,
	BROWSE_MODES,
	BROWSE_PAGE_SIZE,
	BROWSE_SEARCH_MAX,
	BROWSE_SORTS,
} from "./market-browse-limits";
import { MAX_PAGE } from "./pagination";

export {
	BROWSE_DEFAULT_SORT,
	BROWSE_MAX_GROUPS,
	BROWSE_MAX_LIMIT,
	BROWSE_MAX_PRICE,
	BROWSE_MODES,
	BROWSE_PAGE_SIZE,
	BROWSE_SEARCH_MAX,
	BROWSE_SORTS,
	BROWSE_SPARK_DAYS,
	type BrowseMode,
	type BrowseSort,
	PULSE_SHELF_LIMIT,
	PULSE_TICKER_LIMIT,
} from "./market-browse-limits";

/* -------------------------------- requests -------------------------------- */

/** "1" turns a switch on; anything else is a validation error. */
const flag = z
	.enum(["0", "1"])
	.default("0")
	.transform((v) => v === "1");
const cents = z.coerce.number().int().min(0).max(BROWSE_MAX_PRICE);
/** 1 to BROWSE_MAX_LIMIT catalogue item ids, separated by commas. */
const ITEM_IDS_RE = /^[a-f0-9]{24}(?:,[a-f0-9]{24})*$/iu;
const ITEM_IDS_MAX_LENGTH = BROWSE_MAX_LIMIT * 25;

export const browseQuerySchema = z
	.object({
		/** Only items whose lowest price the caller's credits cover (signed in). */
		afford: flag,
		/**
		 * Only these catalogue items (ids separated by commas, at most
		 * `BROWSE_MAX_LIMIT`): the market numbers of a known set of items, such
		 * as the ones the caller has listed.
		 */
		items: z
			.string()
			.max(ITEM_IDS_MAX_LENGTH)
			.regex(ITEM_IDS_RE, "Item ids separated by commas")
			.optional(),
		limit: z.coerce
			.number()
			.int()
			.min(1)
			.max(BROWSE_MAX_LIMIT)
			.default(BROWSE_PAGE_SIZE),
		/** Highest lowest price, in cents. */
		maxPrice: cents.optional(),
		/** Lowest lowest price, in cents. */
		minPrice: cents.optional(),
		/** `credits`: sold for credits. `items`: offered for other items. */
		mode: z.enum(BROWSE_MODES).default("any"),
		page: z.coerce.number().int().min(1).max(MAX_PAGE).default(1),
		/** Part of "quality name", any case. */
		q: z.string().trim().max(BROWSE_SEARCH_MAX).optional(),
		quality: z.string().trim().min(1).max(32).optional(),
		sort: z.enum(BROWSE_SORTS).default(BROWSE_DEFAULT_SORT),
		/**
		 * Only items with a listing that asks for items the caller owns
		 * (signed in).
		 */
		tradable: flag,
		/** Item type, as the catalogue spells it ("Trail", "Name Tag"). */
		type: z.string().trim().min(1).max(48).optional(),
	})
	.refine(
		(q) =>
			q.minPrice === undefined ||
			q.maxPrice === undefined ||
			q.minPrice <= q.maxPrice,
		{ message: "minPrice must not be above maxPrice", path: ["minPrice"] }
	);
export type BrowseQuery = z.infer<typeof browseQuerySchema>;
export type BrowseQueryInput = z.input<typeof browseQuerySchema>;

/* -------------------------------- responses ------------------------------- */

/** One item with active listings, as a card of the grid shows it. */
export const browseGroupSchema = z.object({
	/** Active listings of the item, of both kinds. */
	count: z.number(),
	/** Of them, the listings that ask for items instead of credits. */
	forItemsCount: z.number(),
	item: marketItemSchema,
	/** When the newest active listing was made (ISO). */
	listedAt: z.string(),
	/** Median sale price of the last 24 hours, in cents. Null: no sale. */
	median24h: z.number().nullable(),
	/** Lowest credit price, in cents. Null: every listing asks for items. */
	minPrice: z.number().nullable(),
	/**
	 * Median sale price per UTC day with a sale, oldest first, over the last
	 * `BROWSE_SPARK_DAYS` days. A line needs two points.
	 */
	spark: z.array(z.number()),
	/** Highest open buy order, in cents. Null: nobody is waiting to buy. */
	topOrder: z.number().nullable(),
	/** Credit sales in the last 24 hours. */
	volume24h: z.number(),
});
export type BrowseGroup = z.infer<typeof browseGroupSchema>;

export const browseFacetSchema = z.object({
	/** Items with listings that carry this value. */
	count: z.number(),
	value: z.string(),
});
export type BrowseFacet = z.infer<typeof browseFacetSchema>;

/** A page of the grid, plus the filter values that exist on the market now. */
export const browsePageSchema = z.object({
	facets: z.object({
		qualities: z.array(browseFacetSchema),
		types: z.array(browseFacetSchema),
	}),
	items: z.array(browseGroupSchema),
	limit: z.number(),
	page: z.number(),
	pages: z.number(),
	total: z.number(),
});
export type BrowsePage = z.infer<typeof browsePageSchema>;

/** One sale in the ticker: what sold, for how much and when. Nobody's name. */
export const pulseSaleSchema = z.object({
	/** The time was rebuilt from an old listing and is not exact. */
	approximate: z.boolean(),
	id: z.string(),
	item: marketItemSchema,
	/** Price paid, in cents. */
	price: z.number(),
	soldAt: z.string(),
});
export type PulseSale = z.infer<typeof pulseSaleSchema>;

/** One of the newest listings. */
export const pulseListingSchema = z.object({
	createdAt: z.string(),
	/** The listing asks for items instead of credits. */
	forItems: z.boolean(),
	id: z.string(),
	item: marketItemSchema,
	/** Asking price, in cents. Null: the listing asks for items. */
	price: z.number().nullable(),
});
export type PulseListing = z.infer<typeof pulseListingSchema>;

/** An item by its sales of the last 24 hours. */
export const pulseTradedSchema = z.object({
	item: marketItemSchema,
	median24h: z.number(),
	/** Lowest credit listing now, in cents. Null: none for sale for credits. */
	minPrice: z.number().nullable(),
	volume24h: z.number(),
});
export type PulseTraded = z.infer<typeof pulseTradedSchema>;

/** An item players are waiting to buy. */
export const pulseWantedSchema = z.object({
	item: marketItemSchema,
	/** Lowest credit listing now, in cents. Null: none for sale for credits. */
	minPrice: z.number().nullable(),
	/** The highest price an open buy order offers, in cents. */
	topOrder: z.number(),
	/** Items wanted by all open buy orders of the item. */
	wanted: z.number(),
});
export type PulseWanted = z.infer<typeof pulseWantedSchema>;

export const marketPulseSchema = z.object({
	facts: z.object({
		/** Active listings. */
		forSale: z.number(),
		/** Different items with at least one active listing. */
		items: z.number(),
		/** Open buy orders that have not expired. */
		openOrders: z.number(),
		/** Sales in the last 24 hours, item trades included. */
		sold24h: z.number(),
	}),
	justListed: z.array(pulseListingSchema),
	mostTraded: z.array(pulseTradedSchema),
	ticker: z.array(pulseSaleSchema),
	wanted: z.array(pulseWantedSchema),
});
export type MarketPulse = z.infer<typeof marketPulseSchema>;

/**
 * What one listed copy carries beyond its catalogue item. A Titan inventory
 * row has no level, custom name or effect of its own: a copy differs only by
 * how many it stacks and by the copy number it kept from the old site.
 */
export const listingAttributesSchema = z.object({
	/** Items in the stack the listing sells as one (1 for a single copy). */
	quantity: z.number(),
	/** Copy number from the old site, when the copy has one. */
	serial: z.string().nullable(),
});
export type ListingAttributes = z.infer<typeof listingAttributesSchema>;
