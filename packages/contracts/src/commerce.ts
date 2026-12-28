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

import { OTHER_SHOP_CURRENCIES, SHOP_CURRENCIES } from "./shop-currency";
import { cartVoucherSchema } from "./vouchers";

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

/** What a cart or a purchase costs in gems (#233). */
export const otherTotalSchema = z.object({
	amount: z.number().int().nonnegative(),
	currency: z.enum(OTHER_SHOP_CURRENCIES),
});

/* ------------------------------- requests -------------------------------- */

/** Most copies of one item a single purchase takes (#1823). */
export const MAX_BUY_AMOUNT = 200;

export const buyItemRequestSchema = z.object({
	/** How many copies: all of them are bought, or none. */
	amount: z.number().int().min(1).max(MAX_BUY_AMOUNT).default(1),
	itemId: itemRefSchema,
});
export type BuyItemRequest = z.infer<typeof buyItemRequestSchema>;

/** POST /api/commerce/exppacks/buy and /cheatcodes/buy, both paid in gems. */
export const pricedBuyRequestSchema = buyItemRequestSchema.extend({
	/**
	 * The price of one the buyer saw (credits in cents, or whole gems). When it
	 * costs more by now the answer is 409 `PRICE_CHANGED` and nothing is
	 * charged; when it costs less, the lower price is charged.
	 */
	expectedPrice: z.number().int().nonnegative().optional(),
});
export type PricedBuyRequest = z.infer<typeof pricedBuyRequestSchema>;

/** POST /api/commerce/shop/buy. */
export const shopBuyRequestSchema = pricedBuyRequestSchema.extend({
	/**
	 * The currency of the price the buyer saw (#233). When the item costs
	 * another one by now, the answer is 409 `PRICE_CHANGED` too. Gems need
	 * an `expectedPrice`.
	 */
	currency: z.enum(SHOP_CURRENCIES).default("credits"),
});
export type ShopBuyRequest = z.infer<typeof shopBuyRequestSchema>;

/** Most items one cart holds, over all its lines. */
export const MAX_CART_ITEMS = 100;

/** PUT /api/commerce/cart/items/:id: how many the cart holds; 0 takes it out. */
export const cartQuantitySchema = z.object({
	quantity: z.number().int().min(0).max(MAX_CART_ITEMS),
});

/** PUT /api/commerce/cart/items: any number of lines in one request (#2123). */
export const cartChangesSchema = z.object({
	changes: z
		.array(
			cartQuantitySchema.extend({
				itemId: z.string().regex(/^[a-f0-9]{24}$/i, "Invalid item id"),
			})
		)
		.min(1)
		.max(MAX_CART_ITEMS),
});
export type CartChanges = z.infer<typeof cartChangesSchema>["changes"];

export const giftRequestSchema = z.object({
	/** The price the buyer saw, checked like `expectedPrice` of a buy-now. */
	expectedPrice: z.number().int().nonnegative().optional(),
	itemId: itemRefSchema,
	/** Keep this gift off the drops feed (#1061). */
	offFeed: z.boolean().default(false),
	recipientId: userRefSchema,
});
export type GiftRequest = z.infer<typeof giftRequestSchema>;

export const cartCheckoutRequestSchema = z.object({
	/**
	 * What the buyer saw it cost in gems (#233). A currency that is not in
	 * here is never charged.
	 */
	expectedOther: z
		.array(otherTotalSchema)
		.max(OTHER_SHOP_CURRENCIES.length)
		.optional(),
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
export const CHECKOUT_SLUGS = [
	"titan-plus",
	"giftcard",
	"exp-pack",
	"gem-pack",
] as const;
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

/**
 * Where a card checkout stands. waiting: its payment has not reached us.
 * paid: a TF2 order is paid and staff still send the items. delivered: what
 * was bought is on the account. failed: a payment came in and nothing was
 * delivered. refunded: the payment was refunded in full.
 */
export const CHECKOUT_STATES = [
	"waiting",
	"paid",
	"delivered",
	"failed",
	"refunded",
] as const;
export type CheckoutState = (typeof CHECKOUT_STATES)[number];

/** GET /api/commerce/checkouts/:checkoutId (own checkouts only). */
export const checkoutStatusSchema = z.object({
	/**
	 * A delivered gift card for a friend. `sent`: the friend got the code; else
	 * it could not go to them any more and the buyer has it.
	 */
	friend: z.object({ name: z.string(), sent: z.boolean() }).optional(),
	slug: z.enum([...CHECKOUT_SLUGS, "exchange"]),
	state: z.enum(CHECKOUT_STATES),
});
export type CheckoutStatus = z.infer<typeof checkoutStatusSchema>;

/** Polar's checkout id, as it stands in the return address after paying. */
export const checkoutIdSchema = z
	.string()
	.regex(/^[\w-]{1,100}$/, "Invalid checkout id");

/** POST /api/commerce/admin/credits (root). */
export const adminCreditsRequestSchema = z.object({
	amountCents: centsSchema,
	steamId: z.string().trim().min(1).max(64),
});
export type AdminCreditsRequest = z.infer<typeof adminCreditsRequestSchema>;

/* ------------------------------- responses ------------------------------- */

export const purchaseResultSchema = z.object({
	currency: z.enum(SHOP_CURRENCIES),
	items: z.array(
		z.object({
			/** Only on an item paid in another currency than `currency` (#233). */
			currency: z.enum(SHOP_CURRENCIES).optional(),
			id: z.string(),
			/** The level the delivered copy rolled (null: none; absent on replays). */
			level: z.number().int().nullable().optional(),
			name: z.string(),
			price: z.number().int(),
			quality: z.string(),
		})
	),
	/** What a mixed cart cost besides `total` (#233); absent without any. */
	otherTotals: z.array(otherTotalSchema).optional(),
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

/** Who can buy an item and for how long (#1811); absent without a rule. */
export const saleRulesSchema = z.object({
	/** When its sale ends, else null. */
	endsAt: z.string().nullable(),
	/** Copies still for sale; null without a limit. */
	left: z.number().int().nullable(),
	/** Copies sold in all, at most; null without a limit. */
	limit: z.number().int().nullable(),
	/** Only players with Titan+ can buy it. */
	plusOnly: z.boolean(),
	/** When its sale starts, else null. */
	startsAt: z.string().nullable(),
});
export type SaleRules = z.infer<typeof saleRulesSchema>;

/** One shop catalogue item as the server serializes it. */
export const shopItemSchema = z.object({
	/** `name` with its colour codes, when it has any (#1534, colour-codes). */
	colouredName: z.string().optional(),
	/** What its prices are in, when that is not credits (#233). */
	currency: z.enum(OTHER_SHOP_CURRENCIES).optional(),
	description: z.string(),
	/** A text item's `#RRGGBB|text` (item-effects), null for other items. */
	effect: z.string().nullable().optional(),
	/** Percent of the uses that fail (item-fail-chance); left out at 0. */
	failChance: z.number().int().optional(),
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
	saleRules: saleRulesSchema.optional(),
	/** Copies sold in the last 7 days, only on items that sell well (#1631). */
	soldThisWeek: z.number().int().optional(),
	type: z.string(),
	typeExplanation: z.string().nullable(),
});
export type ShopItem = z.infer<typeof shopItemSchema>;

export const cartSchema = z.object({
	count: z.number().int(),
	/** In the cart but not on sale now: never charged. Absent when none. */
	ended: z
		.array(z.object({ item: shopItemSchema, quantity: z.number().int() }))
		.optional(),
	lines: z.array(
		z.object({
			item: shopItemSchema,
			lineTotal: z.number().int(),
			quantity: z.number().int(),
			unitPrice: z.number().int(),
		})
	),
	/** What it costs in gems (#233); absent without any. */
	otherTotals: z.array(otherTotalSchema).optional(),
	/** What it costs in credits, with the voucher's discount taken off. */
	total: z.number().int(),
	/** The one voucher in the cart (#202). Absent without one. */
	voucher: cartVoucherSchema.optional(),
});

/** The answer to a cart change: the item's name and the cart as it is now. */
export const cartChangeResultSchema = z.object({
	cart: cartSchema,
	name: z.string(),
});

/** The answer to several changes: the cart now, and the lines left as they were. */
export const cartChangesResultSchema = z.object({
	cart: cartSchema,
	refused: z.array(
		z.object({ code: z.string(), itemId: z.string(), message: z.string() })
	),
});
export type CartChangesResult = z.infer<typeof cartChangesResultSchema>;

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
