// Marketplace, mystery boxes and trade offers (/api/market/*): request and
// response shapes shared by the server, web and native clients.
//
// Money: credits are integer cents in every response; request bodies take
// dollar amounts as typed in the UI (`12.5` or `"12.50"`), gems are integers.
import { z } from "zod";

import { historyBriefSchema } from "./item-history";
import {
	LISTING_WANT_MAX_KINDS,
	LISTING_WANT_MAX_QUANTITY,
} from "./market-exchange-limits";
import {
	ITEM_IDS_MAX,
	MYSTERYBOX_NAME_MAX,
	TRADE_MESSAGE_MAX,
} from "./market-limits";
import { unusualEffectSchema } from "./unusual-schemas";

export {
	LISTING_PRICE_MULTIPLIER,
	MYSTERYBOX_MAX_ITEMS,
	MYSTERYBOX_MESSAGE_MAX,
	MYSTERYBOX_NAME_MAX,
	TRADE_MAX_ITEMS_PER_SIDE,
	TRADE_MESSAGE_MAX,
} from "./market-limits";

const OBJECT_ID_RE = /^[a-f0-9]{24}$/i;
const marketId = z.string().regex(OBJECT_ID_RE, "Invalid id");

/* -------------------------------- requests -------------------------------- */

/** Dollar amount as entered in the UI (e.g. 12.5 or "12.50"). */
export const dollarAmountSchema = z.union([
	z.number(),
	z.string().trim().max(20),
]);

/** One thing a listing asks for instead of credits: a catalogue item. */
export const listingWantInputSchema = z.object({
	itemId: marketId,
	quantity: z.number().int().min(1).max(LISTING_WANT_MAX_QUANTITY),
});

export const createListingSchema = z.object({
	inventoryItemId: marketId,
	/** Dollars. With `wants` it is the credits on top and may be left out. */
	price: dollarAmountSchema.default(0),
	/** Sell for items: 1 to 4 wanted catalogue items (empty: sell for credits). */
	wants: z
		.array(listingWantInputSchema)
		.max(LISTING_WANT_MAX_KINDS)
		.default([]),
});
export type CreateListingBody = z.input<typeof createListingSchema>;

export const createMysteryboxSchema = z.object({
	/**
	 * Inventory rows of the seller; the box holds them until it is sold or
	 * withdrawn. The service refuses more than MYSTERYBOX_MAX_ITEMS.
	 */
	itemIds: z.array(marketId).min(1).max(ITEM_IDS_MAX),
	// Raw input may be longer; the server strips markup and truncates.
	message: z.string().max(2000).default(""),
	name: z.string().trim().min(1).max(MYSTERYBOX_NAME_MAX),
	price: dollarAmountSchema,
});
export type CreateMysteryboxBody = z.input<typeof createMysteryboxSchema>;

export const tradePartnerQuerySchema = z.object({
	partner: z.string().trim().min(1).max(32),
	secret: z.string().trim().min(1).max(64),
});

export const sendOfferSchema = tradePartnerQuerySchema.extend({
	message: z
		.string()
		.max(TRADE_MESSAGE_MAX * 2)
		.default(""),
	/**
	 * Send as a gift (#1351): the offer must ask for nothing back, and each
	 * item the partner receives carries "Gifted by <sender>".
	 */
	gift: z.boolean().optional(),
	myCredits: dollarAmountSchema.default(0),
	myGems: z.number().int().min(0).max(1e12).default(0),
	/** The service refuses more than TRADE_MAX_ITEMS_PER_SIDE on either side. */
	myItems: z.array(marketId).max(ITEM_IDS_MAX).default([]),
	// May be empty for an offer that asks for nothing ("Send"): the server
	// then requires that the partner lets anyone send them gifts.
	secret: z.string().trim().max(64).default(""),
	theirCredits: dollarAmountSchema.default(0),
	theirGems: z.number().int().min(0).max(1e12).default(0),
	theirItems: z.array(marketId).max(ITEM_IDS_MAX).default([]),
});
export type SendOfferBody = z.input<typeof sendOfferSchema>;

export const OFFER_BOXES = ["received", "sent", "history"] as const;
export type OfferBox = (typeof OFFER_BOXES)[number];

/* -------------------------------- responses ------------------------------- */

export const marketItemSchema = z.object({
	description: z.string(),
	/** A text item's `#RRGGBB|text` (item-effects), null for other items. */
	effect: z.string().nullable().optional(),
	id: z.string(),
	image: z.string(),
	legacyId: z.union([z.number(), z.string()]).nullable(),
	name: z.string(),
	/** Shop price in cents (0 = not sold in the shop). */
	price: z.number(),
	quality: z.string(),
	type: z.string(),
	/** The effect of an Unusual title (#1449): set on that one copy only. */
	unusual: unusualEffectSchema.nullable().optional(),
});
export type MarketItem = z.infer<typeof marketItemSchema>;

export const marketUserSchema = z.object({
	avatar: z.string(),
	legacyId: z.union([z.number(), z.string()]).nullable(),
	name: z.string(),
	nameColor: z.string(),
	steamId: z.string(),
	userId: z.string(),
});
export type MarketUser = z.infer<typeof marketUserSchema>;

export const listingGroupSchema = z.object({
	count: z.number(),
	/** How many of `count` ask for items instead of credits (absent: none). */
	forItems: z.number().optional(),
	item: marketItemSchema,
	/** Lowest credit price, in cents (0 when every listing asks for items). */
	minPrice: z.number(),
	/** Highest open buy order for the item, in cents (absent: none). */
	topOrder: z.number().optional(),
	/** Sales of the item in the last 24 hours (absent: none). */
	volume24h: z.number().optional(),
});
export type ListingGroup = z.infer<typeof listingGroupSchema>;

/** One wanted item of a listing that sells for items. */
export const listingWantSchema = z.object({
	/** Copies the signed-in viewer owns and could give (0 when signed out). */
	have: z.number(),
	item: marketItemSchema,
	quantity: z.number(),
});
export type ListingWant = z.infer<typeof listingWantSchema>;

export const listingSchema = z.object({
	/**
	 * What this copy carries beyond its catalogue item (the same shape as
	 * `listingAttributesSchema` in ./market-browse, which imports this file).
	 */
	attributes: z
		.object({ quantity: z.number(), serial: z.string().nullable() })
		.optional(),
	createdAt: z.string(),
	/** The listing asks for items (`wants`); `price` is the credits on top. */
	forItems: z.boolean(),
	/** Owners so far and first sight of the listed copy (item history). */
	history: historyBriefSchema.nullable().optional(),
	id: z.string(),
	item: marketItemSchema.nullable(),
	legacyId: z.union([z.number(), z.string()]).nullable(),
	/** Credits asked, in cents. With `wants` it is the credits on top (0: none). */
	price: z.number(),
	seller: marketUserSchema,
	/** Serial of the listed copy: links to `/item/<serial>`. */
	serial: z.number().nullable().optional(),
	/**
	 * The signed-in viewer could close the deal now: the credits, and every
	 * wanted item. False when signed out and on the viewer's own listing.
	 */
	viewerCanFulfil: z.boolean(),
	/** Items asked instead of credits (empty: a credit listing). */
	wants: z.array(listingWantSchema),
});
export type Listing = z.infer<typeof listingSchema>;

/** One item's active listings, cheapest first (cursor-paginated `listings`). */
export const itemListingsSchema = z.object({
	item: marketItemSchema,
	listings: z.array(listingSchema),
	nextCursor: z.string().nullable(),
});
export type ItemListings = z.infer<typeof itemListingsSchema>;

/**
 * One item of the Marketplace without its listings: the item page reads it
 * on its own, so a failed listings read only fails the listings panel.
 */
export const marketItemPageSchema = z.object({ item: marketItemSchema });
export type MarketItemPage = z.infer<typeof marketItemPageSchema>;

export const createListingResultSchema = z.object({
	id: z.string(),
	item: marketItemSchema,
	message: z.string(),
	price: z.number(),
});
export type CreateListingResult = z.infer<typeof createListingResultSchema>;

export const buyListingResultSchema = z.object({
	item: marketItemSchema.nullable(),
	label: z.string(),
	/** The bought copy's level (null: none, #852); a retried buy sends it too. */
	level: z.number().int().nullable().optional(),
	price: z.number(),
});
export type BuyListingResult = z.infer<typeof buyListingResultSchema>;

export const removeListingResultSchema = z.object({
	item: marketItemSchema.nullable(),
	label: z.string(),
});
export type RemoveListingResult = z.infer<typeof removeListingResultSchema>;

export const mysteryboxSchema = z.object({
	createdAt: z.string(),
	id: z.string(),
	itemCount: z.number(),
	message: z.string(),
	name: z.string(),
	price: z.number(),
	seller: marketUserSchema,
	status: z.string(),
});
export type Mysterybox = z.infer<typeof mysteryboxSchema>;

export const boxContentSchema = z.object({
	/** The held copy (not an inventory row id). */
	id: z.string(),
	item: marketItemSchema.nullable(),
	position: z.number(),
});
export type BoxContent = z.infer<typeof boxContentSchema>;

export const mysteryboxDetailSchema = mysteryboxSchema.extend({
	contents: z.array(boxContentSchema).nullable(),
	isBuyer: z.boolean(),
});
export type MysteryboxDetail = z.infer<typeof mysteryboxDetailSchema>;

export const buyMysteryboxResultSchema = z.object({
	id: z.string(),
	items: z.array(boxContentSchema),
	name: z.string(),
	price: z.number(),
});
export type BuyMysteryboxResult = z.infer<typeof buyMysteryboxResultSchema>;

/** An inventory item the seller can put into a new mystery box. */
export const stakeItemSchema = z.object({
	/** The inventory row. */
	id: z.string(),
	item: marketItemSchema,
});
export type StakeItem = z.infer<typeof stakeItemSchema>;

export const inventoryEntrySchema = z.object({
	favourite: z.boolean(),
	inventoryItemId: z.string(),
	item: marketItemSchema,
});
export type InventoryEntry = z.infer<typeof inventoryEntrySchema>;

/**
 * The caller's market stall: shelves it has and uses (`used` can be above
 * `total` for listings made before the limit), the Shelf Expanders in their
 * inventory, and the expander's market page for a player who has none.
 */
export const marketShelvesSchema = z.object({
	expanderItemId: z.string().nullable(),
	expanders: z.array(inventoryEntrySchema),
	total: z.number().int(),
	used: z.number().int(),
});
export type MarketShelves = z.infer<typeof marketShelvesSchema>;

export const TRADE_STATUSES = [
	"pending",
	"accepted",
	"declined",
	"cancelled",
	"expired",
	"invalid",
] as const;
export type TradeStatus = (typeof TRADE_STATUSES)[number];

export const offerSideSchema = z.object({
	credits: z.number(),
	gems: z.number(),
	items: z.array(
		z.object({
			inventoryItemId: z.string(),
			item: marketItemSchema.nullable(),
			/** Serial of the copy: links to `/item/<serial>`. */
			serial: z.number().nullable().optional(),
		})
	),
	user: marketUserSchema,
});
export type OfferSide = z.infer<typeof offerSideSchema>;

export const tradeOfferSchema = z.object({
	createdAt: z.string(),
	endedAt: z.string().nullable(),
	expiresAt: z.string(),
	/** Sent as a gift (#1351). */
	gift: z.boolean().optional(),
	id: z.string(),
	message: z.string(),
	partner: offerSideSchema,
	ref: z.string(),
	/** The viewer's role in this offer. */
	role: z.enum(["sender", "partner"]),
	sender: offerSideSchema,
	status: z.enum(TRADE_STATUSES),
});
export type TradeOffer = z.infer<typeof tradeOfferSchema>;

export const PARTNER_STATUSES = ["ok", "private", "self", "mismatch"] as const;
export type PartnerStatus = (typeof PARTNER_STATUSES)[number];

export const partnerCheckSchema = z.object({
	partner: marketUserSchema,
	status: z.enum(PARTNER_STATUSES),
});
export type PartnerCheck = z.infer<typeof partnerCheckSchema>;

export const partnerInventorySchema = z.object({
	canRequestCredits: z.boolean(),
	canRequestGems: z.boolean(),
	items: z.array(inventoryEntrySchema),
	partner: marketUserSchema,
});
export type PartnerInventory = z.infer<typeof partnerInventorySchema>;

export const tradeUrlSchema = z.object({
	partner: z.string(),
	secret: z.string(),
});
export type TradeUrl = z.infer<typeof tradeUrlSchema>;

export const offerCountsSchema = z.object({
	received: z.number(),
	sent: z.number(),
});
export type OfferCounts = z.infer<typeof offerCountsSchema>;

export const offerTransitionSchema = z.object({
	id: z.string(),
	status: z.enum(TRADE_STATUSES),
});
export type OfferTransition = z.infer<typeof offerTransitionSchema>;

export const idResultSchema = z.object({ id: z.string() });

export const createMysteryboxResultSchema = z.object({
	id: z.string(),
	itemCount: z.number(),
});

/** `{ items }` wrapper of the non-paginated market lists (capped server-side). */
export const itemsOf = <T extends z.ZodType>(item: T) =>
	z.object({ items: z.array(item) });
export interface Items<T> {
	items: T[];
}
