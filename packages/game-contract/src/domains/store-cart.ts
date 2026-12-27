// Game contract — store domain: the website's shopping cart as an in-game menu
// (#1953, titan-store cart.sp). `GET /players/:steamId64/cart` reads it;
// `store.cart.set`, `store.cart.clear` and `store.cart.checkout` change and pay
// it (all immediate: a player waits for the answer). `store.cart.add` is in
// ./store.ts.
import { z } from "zod";
import { defineEvent } from "../registry";
import { ItemRef, StoreOtherCurrency } from "./store";

/** Cents as text: a full cart can cost more than the plugin's 32-bit int holds. */
export const CartCents = z.string().regex(/^\d{1,15}$/, "Invalid cents");

/** Gems fit the plugin's 32-bit int; more is shown as this. */
export const CART_OTHER_MAX = 2_147_483_647;
const OtherAmount = z.number().int().min(0).max(CART_OTHER_MAX);

/** Most units one cart holds (commerce `MAX_CART_UNITS`). */
const CART_MAX_UNITS = 100;

export const StoreCartSetPayload = z.object({
	itemRef: ItemRef,
	/** Units the cart holds afterwards; 0 takes the item out. */
	quantity: z.number().int().min(0).max(CART_MAX_UNITS),
});
export type StoreCartSetPayload = z.infer<typeof StoreCartSetPayload>;
export const StoreCartSetResult = z.object({
	cartCount: z.number().int().min(0),
	name: z.string(),
	quantity: z.number().int().min(0),
});
export type StoreCartSetResult = z.infer<typeof StoreCartSetResult>;

export const storeCartSet = defineEvent({
	class: "value",
	description:
		"The cart holds exactly `quantity` of an item that is in it (commerce `setCartQuantity`: NOT_IN_CART, CART_FULL, NOT_PURCHASABLE, SALE_ENDED); 0 takes it out.",
	domain: "store",
	emitters: ["titan-store"],
	immediate: true,
	limits: { perPlayerPerMinute: 60, perServerPerMinute: 300 },
	payload: StoreCartSetPayload,
	result: StoreCartSetResult,
	type: "store.cart.set",
});

export const StoreCartClearResult = z.object({
	/** Units taken out. */
	removed: z.number().int().min(0),
});
export type StoreCartClearResult = z.infer<typeof StoreCartClearResult>;

export const storeCartClear = defineEvent({
	class: "value",
	description:
		"Empty the player's cart (commerce `clearCart`). An empty cart is not an error.",
	domain: "store",
	emitters: ["titan-store"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	payload: z.object({}).strict(),
	result: StoreCartClearResult,
	type: "store.cart.clear",
});

export const StoreCartCheckoutPayload = z.object({
	/**
	 * The gems on the confirm screen (#233). More, or a currency that is not in
	 * here, is refused, never charged.
	 */
	expectedOther: z
		.array(z.object({ amount: OtherAmount, currency: StoreOtherCurrency }))
		.max(1)
		.optional(),
	/** The total on the confirm screen; a higher one is refused, never charged. */
	expectedTotalCents: CartCents,
});
export type StoreCartCheckoutPayload = z.infer<typeof StoreCartCheckoutPayload>;
export const StoreCartCheckoutResult = z.object({
	balanceCents: CartCents,
	/** Units bought. */
	count: z.number().int().min(1),
	/** The first items bought, equal ones together. */
	items: z
		.array(
			z.object({
				/** Units. */
				n: z.number().int().min(1),
				name: z.string(),
				quality: z.string(),
			})
		)
		.max(10),
	/** What was paid besides credits (#233); absent without any. */
	other: z
		.array(
			z.object({
				amount: OtherAmount,
				/** Balance after paying. */
				balance: OtherAmount,
				currency: StoreOtherCurrency,
			})
		)
		.optional(),
	totalCents: CartCents,
});
export type StoreCartCheckoutResult = z.infer<typeof StoreCartCheckoutResult>;

export const storeCartCheckout = defineEvent({
	class: "value",
	description:
		"Pay everything in the player's cart, each item in its own currency (#233), like the website's checkout (commerce `cartSpec`: sale prices, the cart's voucher, sale rules) inside the event transaction: the cart is emptied, the items granted and the balances debited together or not at all, once per event id. Costs more than `expectedTotalCents` or `expectedOther` → PRICE_CHANGED; also CART_EMPTY, CART_CHANGED, INSUFFICIENT_FUNDS, SOLD_OUT, PLUS_REQUIRED and VOUCHER_*. Never a gift.",
	domain: "store",
	emitters: ["titan-store"],
	immediate: true,
	limits: { perPlayerPerMinute: 20, perServerPerMinute: 300 },
	payload: StoreCartCheckoutPayload,
	result: StoreCartCheckoutResult,
	type: "store.cart.checkout",
});

/** The player's cart as the in-game menu shows it (`GET /players/:steamId64/cart`). */
export const GameCart = z.object({
	balanceCents: CartCents,
	/** Units that can be paid for. */
	count: z.number().int().min(0),
	/** Items whose sale ended: shown, never paid for. */
	ended: z.array(
		z.object({
			n: z.number().int().min(1),
			name: z.string(),
			quality: z.string(),
			ref: z.string(),
		})
	),
	/** Balance after paying ("0" when it does not cover the total). */
	leftCents: CartCents,
	lines: z.array(
		z.object({
			/** What its two amounts are in when that is not credits (#233). */
			cur: StoreOtherCurrency.optional(),
			/** Units. */
			n: z.number().int().min(1),
			name: z.string(),
			quality: z.string(),
			/** itemRef. */
			ref: z.string(),
			totalCents: CartCents,
			unitCents: CartCents,
		})
	),
	/** What the balance is short ("0" when it covers the total). */
	missingCents: CartCents,
	/** What the cart costs besides credits (#233); absent without any. */
	other: z
		.array(
			z.object({
				amount: OtherAmount,
				balance: OtherAmount,
				currency: StoreOtherCurrency,
				/** Balance after paying (0 when it does not cover the amount). */
				left: OtherAmount,
				/** What the balance is short (0 when it covers the amount). */
				missing: OtherAmount,
			})
		)
		.optional(),
	/** To pay, the voucher's discount taken off. */
	totalCents: CartCents,
	voucher: z
		.object({
			discountCents: CartCents,
			name: z.string(),
			/** Why it takes nothing off now ("" when it does). */
			problem: z.string(),
		})
		.nullable(),
});
export type GameCart = z.infer<typeof GameCart>;
