// Outpost-style trade listings: items the trader has (from their own
// backpack) for items, keys and metal, or offers they want.

import { z } from "zod";

import { itemSpecSchema } from "./item-spec";
import { assetIdSchema, describedItemSchema, ownedItemSchema } from "./items";
import {
	noteSchema,
	postBrowseShape,
	postSchema,
	tradeTextSchema,
} from "./posts";
import { priceSchema } from "./price";
import { cursorPageSchema, searchParamsSchema } from "./query";
import { tradeOfferUrlSchema } from "./steam";

export const MAX_LISTING_HAVES = 20;
export const MAX_LISTING_WANTS = 20;
export const MAX_OFFERS_TEXT = 80;
/** Live listings one trader may have at once. */
export const MAX_LIVE_LISTINGS = 25;

const offersWant = z.strictObject({
	kind: z.literal("offers"),
	/** What kind of offers, as in "any craft hat" or "offers". */
	text: tradeTextSchema(MAX_OFFERS_TEXT, 1),
});
const currencyWant = z.strictObject({
	kind: z.literal("currency"),
	price: priceSchema,
});

/** item: a catalog item by spec; currency: keys and metal; offers: free text. */
export const WANT_KINDS = ["item", "currency", "offers"] as const;

export const wantInputSchema = z.discriminatedUnion("kind", [
	z.strictObject({ kind: z.literal("item"), spec: itemSpecSchema }),
	currencyWant,
	offersWant,
]);
export type WantInput = z.infer<typeof wantInputSchema>;

export const wantSchema = z.discriminatedUnion("kind", [
	z.object({ item: describedItemSchema, kind: z.literal("item") }),
	currencyWant,
	offersWant,
]);
export type Want = z.infer<typeof wantSchema>;

const havesSchema = z
	.array(assetIdSchema)
	.min(1)
	.max(MAX_LISTING_HAVES)
	.refine((ids) => new Set(ids).size === ids.length, "Duplicate asset id");

export const listingInputSchema = z.strictObject({
	haves: havesSchema,
	note: noteSchema.optional(),
	tradeOfferUrl: tradeOfferUrlSchema,
	wants: z.array(wantInputSchema).min(1).max(MAX_LISTING_WANTS),
});
export type ListingInput = z.infer<typeof listingInputSchema>;

export const listingUpdateSchema = listingInputSchema
	.partial()
	.refine((update) => Object.keys(update).length > 0, "Nothing to update");
export type ListingUpdate = z.infer<typeof listingUpdateSchema>;

export const listingSchema = postSchema.extend({
	haves: z.array(ownedItemSchema),
	tradeOfferUrl: z.string(),
	wants: z.array(wantSchema),
});
export type Listing = z.infer<typeof listingSchema>;

/**
 * Which side of a listing the item filter looks at, as the Outpost search
 * did: have (default) finds listings offering a matching item, want finds
 * listings that would take such an item, any finds either.
 */
export const LISTING_SIDES = ["have", "want", "any"] as const;
export type ListingSide = (typeof LISTING_SIDES)[number];

export const listingBrowseSchema = searchParamsSchema({
	...postBrowseShape,
	side: z.enum(LISTING_SIDES).optional(),
});
export type ListingBrowse = z.infer<typeof listingBrowseSchema>;

export const listingPageSchema = cursorPageSchema(listingSchema);
export type ListingPage = z.infer<typeof listingPageSchema>;
