// backpack.tf-style classifieds: buy and sell orders for one item at a price
// in keys and metal.

import { z } from "zod";

import { itemSpecSchema } from "./item-spec";
import { assetIdSchema, describedItemSchema } from "./items";
import { noteSchema, postBrowseShape, postSchema } from "./posts";
import { priceSchema } from "./price";
import { cursorPageSchema, searchParamsSchema } from "./query";
import { tradeOfferUrlSchema } from "./steam";

export const INTENTS = ["buy", "sell"] as const;
export const intentSchema = z.enum(INTENTS);
export type Intent = z.infer<typeof intentSchema>;

/** Live orders one trader may have at once. */
export const MAX_LIVE_CLASSIFIEDS = 100;
/** Orders per side in an order book, and counter orders in a match list. */
export const ORDER_BOOK_DEPTH = 20;

const orderFields = {
	note: noteSchema.optional(),
	price: priceSchema,
	tradeOfferUrl: tradeOfferUrlSchema.optional(),
};

/** A buy order names the item by spec; a sell order points at an owned asset. */
export const classifiedInputSchema = z.discriminatedUnion("intent", [
	z.strictObject({
		intent: z.literal("buy"),
		spec: itemSpecSchema,
		...orderFields,
	}),
	z.strictObject({
		assetId: assetIdSchema,
		intent: z.literal("sell"),
		...orderFields,
	}),
]);
export type ClassifiedInput = z.infer<typeof classifiedInputSchema>;

export const classifiedUpdateSchema = z
	.strictObject(orderFields)
	.partial()
	.refine((update) => Object.keys(update).length > 0, "Nothing to update");
export type ClassifiedUpdate = z.infer<typeof classifiedUpdateSchema>;

export const classifiedSchema = postSchema.extend({
	/** The owned asset a sell order is for; null on buy orders. */
	assetId: assetIdSchema.nullable(),
	intent: intentSchema,
	item: describedItemSchema,
	price: priceSchema,
	tradeOfferUrl: z.string().nullable(),
});
export type Classified = z.infer<typeof classifiedSchema>;

export const classifiedBrowseSchema = searchParamsSchema({
	...postBrowseShape,
	intent: intentSchema.optional(),
});
export type ClassifiedBrowse = z.infer<typeof classifiedBrowseSchema>;

export const classifiedPageSchema = cursorPageSchema(classifiedSchema);
export type ClassifiedPage = z.infer<typeof classifiedPageSchema>;

/** The order book of one item: the spec reads from the query string. */
export const orderBookQuerySchema = searchParamsSchema(itemSpecSchema.shape);

export const orderBookSchema = z.object({
	/** Highest bids first. */
	buys: z.array(classifiedSchema),
	/** Lowest asks first. */
	sells: z.array(classifiedSchema),
});
export type OrderBook = z.infer<typeof orderBookSchema>;

/** A new order and the live counter orders it already meets. */
export const classifiedCreatedSchema = z.object({
	matches: z.array(classifiedSchema),
	order: classifiedSchema,
});
export type ClassifiedCreated = z.infer<typeof classifiedCreatedSchema>;
