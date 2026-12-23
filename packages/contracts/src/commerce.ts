/**
 * Commerce wire contracts shared by the API server, web and native.
 *
 * Money on the wire is always an integer in minor units: credits in cents
 * (`*Cents`), gems as whole gems. Clients convert dollars to cents in the UI
 * (`dollarsToCents`) and never send dollars or strings.
 *
 * Purchases and checkouts are idempotent through the `Idempotency-Key`
 * header (see ./idempotency); bodies carry no request id.
 */
import { z } from "zod";

export { dollarsToCents } from "./money";

/** StoreItem ObjectId or legacy numeric item id. */
export const itemRefSchema = z
	.string()
	.trim()
	.regex(/^([a-f0-9]{24}|\d{1,9})$/i, "Invalid item id");
export const userRefSchema = z
	.string()
	.regex(/^[a-f0-9]{24}$/i, "Invalid user id");

/** Largest single credit amount (cents) staff tools accept: $1,000,000. */
export const MAX_CREDIT_CENTS = 100_000_000;
export const centsSchema = z.number().int().positive().max(MAX_CREDIT_CENTS);

/* ------------------------------- requests -------------------------------- */

export const buyItemRequestSchema = z.object({ itemId: itemRefSchema });
export type BuyItemRequest = z.infer<typeof buyItemRequestSchema>;

/** POST /api/commerce/shop/buy. */
export const shopBuyRequestSchema = buyItemRequestSchema.extend({
	/**
	 * The price the buyer saw (credits, cents). When the item costs more by
	 * now the answer is 409 `PRICE_CHANGED` and nothing is charged; when it
	 * costs less, the lower price is charged.
	 */
	expectedPrice: z.number().int().nonnegative().optional(),
});
export type ShopBuyRequest = z.infer<typeof shopBuyRequestSchema>;

export const giftRequestSchema = z.object({
	itemId: itemRefSchema,
	/** Keep this gift off the drops feed (#1061). */
	offFeed: z.boolean().default(false),
	recipientId: userRefSchema,
});
export type GiftRequest = z.infer<typeof giftRequestSchema>;

export const cartCheckoutRequestSchema = z.object({
	/** The total the buyer saw, checked like `expectedPrice` of a buy-now. */
	expectedTotal: z.number().int().nonnegative().optional(),
	/** Keep a gifted cart off the drops feed (#1061). */
	offFeed: z.boolean().default(false),
	recipientId: userRefSchema.nullish(),
});
export type CartCheckoutRequest = z.infer<typeof cartCheckoutRequestSchema>;

export const exchangeSellRequestSchema = z.object({
	gems: z.number().int().positive(),
});
export const exchangeWithdrawRequestSchema = z.object({
	refined: z.number().int().positive(),
});
export const tf2OrderRequestSchema = z.object({
	quantity: z.number().int().positive(),
	type: z.enum(["key", "refined"]),
});

/** Real-money products a client may start a checkout for. */
export const CHECKOUT_SLUGS = ["titan-plus", "giftcard", "exp-pack"] as const;
export type CheckoutSlug = (typeof CHECKOUT_SLUGS)[number];

/** POST /api/commerce/checkout — the server picks product, price and URLs. */
export const checkoutRequestSchema = z
	.object({
		/** Gift cards only: user who is told the code. */
		recipientId: userRefSchema.nullish(),
		slug: z.enum(CHECKOUT_SLUGS),
	})
	.strict();
export type CheckoutRequest = z.infer<typeof checkoutRequestSchema>;

export const checkoutResponseSchema = z.object({ url: z.url() });
export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>;

/** POST /api/commerce/admin/credits (root). */
export const adminCreditsRequestSchema = z.object({
	amountCents: centsSchema,
	steamId: z.string().trim().min(1).max(64),
});
export type AdminCreditsRequest = z.infer<typeof adminCreditsRequestSchema>;

/* ------------------------------- responses ------------------------------- */

export const purchaseResultSchema = z.object({
	currency: z.enum(["credits", "gems"]),
	items: z.array(
		z.object({
			id: z.string(),
			/** The level the delivered copy rolled (null: none; absent on replays). */
			level: z.number().int().nullable().optional(),
			name: z.string(),
			price: z.number().int(),
			quality: z.string(),
		})
	),
	purchaseId: z.string(),
	recipient: z.object({ id: z.string(), name: z.string() }).nullable(),
	/** True when this request was already processed (nothing charged again). */
	replayed: z.boolean(),
	/** In `currency` units (credits: cents). */
	total: z.number().int(),
});
export type PurchaseResult = z.infer<typeof purchaseResultSchema>;

/** Most shop items one player can star (keeps the list one page). */
export const MAX_STORE_FAVOURITES = 200;

const levelRangeSchema = z
	.object({ max: z.number().int(), min: z.number().int() })
	.nullable();

/** One shop catalogue item as the server serializes it. */
export const shopItemSchema = z.object({
	description: z.string(),
	/** A text item's `#RRGGBB|text` (item-effects), null for other items. */
	effect: z.string().nullable().optional(),
	featured: z.boolean(),
	id: z.string(),
	image: z.string(),
	legacyId: z.number().int().nullable(),
	levelRange: levelRangeSchema,
	name: z.string(),
	parentId: z.string().nullable(),
	previewable: z.boolean(),
	price: z.number().int(),
	quality: z.string(),
	sale: z.number(),
	salePrice: z.number().int(),
	type: z.string(),
	typeExplanation: z.string().nullable(),
});
export type ShopItem = z.infer<typeof shopItemSchema>;

/** GET /api/commerce/shop/favourites: newest star first. */
export const storeFavouritesResponseSchema = z.object({
	/** Every starred item id (also ones no longer in the shop). */
	itemIds: z.array(z.string()),
	/** Starred items still sold in the shop. */
	items: z.array(shopItemSchema),
	max: z.number().int(),
});
export type StoreFavouritesResponse = z.infer<
	typeof storeFavouritesResponseSchema
>;

/** PUT / DELETE /api/commerce/shop/favourites/:id. */
export const storeFavouriteResultSchema = z.object({
	favourite: z.boolean(),
	itemId: z.string(),
});
export type StoreFavouriteResult = z.infer<typeof storeFavouriteResultSchema>;

/** GET /api/commerce/owned: how many of each item I have; nothing at 0. */
export const ownedItemsSchema = z.object({
	counts: z.record(z.string(), z.number().int().positive()),
});
export type OwnedItems = z.infer<typeof ownedItemsSchema>;

/* -------------------------------- helpers -------------------------------- */

// dollarsToCents lives in ./money (zod-free) and is re-exported above.
