// The cart's amounts (#1533, #1823): the numbers move on the page at once and
// the save follows (./use-change-cart).
import { MAX_CART_ITEMS } from "@hype/contracts/commerce";
import type { Balances } from "@hype/contracts/core";
import {
	OTHER_SHOP_CURRENCIES,
	type OtherTotal,
	SHOP_CURRENCIES,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";
import { voucherDiscount } from "@hype/contracts/voucher-discount";
import type { CartVoucher } from "@hype/contracts/vouchers";

import type { Cart, CartLine } from "./types";

/** What the server lets a cart hold. */
export const CART_LIMIT = MAX_CART_ITEMS;

/** The places in use: a unit whose sale ended keeps its own until it is out. */
export const placesInUse = ({ count, ended = [] }: Cart): number =>
	ended.reduce((sum, { quantity }) => sum + quantity, count);

/** How many of an item the cart should hold; 0 takes it out. */
export interface CartChange {
	itemId: string;
	quantity: number;
}

/** What the voucher takes off these lines; one that stopped working, nothing. */
function changedVoucher(
	voucher: CartVoucher,
	lines: readonly CartLine[]
): CartVoucher {
	if (voucher.problem !== null && voucher.problem !== "no-match") {
		return voucher;
	}
	const discount = voucherDiscount(
		{ ...voucher, itemIds: voucher.items.map(({ id }) => id) },
		lines.map(({ item, quantity, unitPrice }) => ({
			itemId: item.id,
			price: unitPrice,
			quantity,
		}))
	);
	return { ...voucher, discount, problem: discount > 0 ? null : "no-match" };
}

const sumOf = (lines: readonly CartLine[]) =>
	lines.reduce((sum, line) => sum + line.lineTotal, 0);

/** What the lines cost in gems (#233). */
const otherTotalsOf = (lines: readonly CartLine[]): OtherTotal[] =>
	OTHER_SHOP_CURRENCIES.map((currency) => ({
		amount: sumOf(lines.filter(({ item }) => item.currency === currency)),
		currency,
	})).filter(({ amount }) => amount > 0);

/** What the cart costs in one currency. */
const costIn = (cart: Cart, currency: ShopCurrency): number =>
	currency === "credits"
		? cart.total
		: (cart.otherTotals?.find((one) => one.currency === currency)?.amount ?? 0);

/** What a player still has to get: credits in cents, or whole gems. */
export interface MissingAmount {
	amount: number;
	currency: ShopCurrency;
}

/** What the player has too little of for the cart, credits first, or null. */
export const missingFor = (
	cart: Cart,
	balances: Pick<Balances, ShopCurrency> | undefined
): MissingAmount | null =>
	SHOP_CURRENCIES.map((currency) => ({
		amount: costIn(cart, currency) - (balances?.[currency] ?? 0),
		currency,
	})).find(({ amount }) => amount > 0) ?? null;

/** The cart with one line's new amount, before the server has answered. */
export function changedCart(
	cart: Cart,
	{ itemId, quantity }: CartChange
): Cart {
	const lines = cart.lines
		.map((line) =>
			line.item.id === itemId
				? { ...line, lineTotal: line.unitPrice * quantity, quantity }
				: line
		)
		.filter((line) => line.quantity > 0);
	// A voucher takes something off credits only.
	const inCredits = lines.filter(({ item }) => !item.currency);
	const voucher = cart.voucher && changedVoucher(cart.voucher, inCredits);
	const full = sumOf(inCredits);
	const otherTotals = otherTotalsOf(lines);
	return {
		count: lines.reduce((sum, line) => sum + line.quantity, 0),
		// One whose sale ended can only be taken out (#312).
		ended: cart.ended?.filter(({ item }) => quantity > 0 || item.id !== itemId),
		lines,
		total: voucher ? full - voucher.discount : full,
		...(otherTotals.length > 0 ? { otherTotals } : {}),
		...(voucher ? { voucher } : {}),
	};
}

/** The cart with every amount that is still on its way to the server. */
export function cartWithDrafts(
	cart: Cart | undefined,
	drafts: ReadonlyMap<string, number>
): Cart | undefined {
	let shown = cart;
	for (const [itemId, quantity] of drafts) {
		shown = shown && changedCart(shown, { itemId, quantity });
	}
	return shown;
}

/**
 * The most of an item, up to `limit`, that `balance` pays for next to the rest
 * of the cart, with the voucher taken off. `balance` is in the item's currency.
 */
export function mostInCart(
	cart: Cart,
	itemId: string,
	balance: number,
	limit: number
): number {
	const currency =
		cart.lines.find(({ item }) => item.id === itemId)?.item.currency ??
		"credits";
	let most = 0;
	let over = limit + 1;
	while (over - most > 1) {
		const quantity = Math.floor((most + over) / 2);
		const cost = costIn(changedCart(cart, { itemId, quantity }), currency);
		if (cost <= balance) {
			most = quantity;
		} else {
			over = quantity;
		}
	}
	return most;
}
