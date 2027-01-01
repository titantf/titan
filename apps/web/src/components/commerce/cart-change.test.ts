/// <reference types="bun" />
// The cart moves on the tap (#1533) and takes any amount at once (#1823).
import { describe, expect, test } from "bun:test";
import type { CartVoucher } from "@hype/contracts/vouchers";

import {
	cartWithDrafts,
	changedCart,
	missingFor,
	mostInCart,
	placesInUse,
} from "./cart-change";
import type { Cart, CartLine } from "./types";

const line = (id: string, quantity: number, unitPrice: number) =>
	({
		item: { id },
		lineTotal: unitPrice * quantity,
		quantity,
		unitPrice,
	}) as CartLine;
const CART: Cart = {
	count: 3,
	lines: [line("a", 2, 100), line("b", 1, 50)],
	total: 250,
};
const shown = (cart: Cart) => ({
	count: cart.count,
	lines: cart.lines.map((l) => [l.item.id, l.quantity, l.lineTotal]),
	total: cart.total,
});

describe("changedCart", () => {
	test("a line takes its new amount", () => {
		expect(shown(changedCart(CART, { itemId: "a", quantity: 60 }))).toEqual({
			count: 61,
			lines: [
				["a", 60, 6000],
				["b", 1, 50],
			],
			total: 6050,
		});
	});

	test("none of it takes the line away", () => {
		expect(shown(changedCart(CART, { itemId: "a", quantity: 0 }))).toEqual({
			count: 1,
			lines: [["b", 1, 50]],
			total: 50,
		});
	});

	test("an item that is not in the cart changes nothing", () => {
		expect(shown(changedCart(CART, { itemId: "c", quantity: 4 }))).toEqual(
			shown(CART)
		);
	});

	test("an item whose sale ended stays listed until it is taken out", () => {
		const { item } = line("old", 1, 100);
		const cart: Cart = { ...CART, ended: [{ item, quantity: 2 }] };
		const more = changedCart(cart, { itemId: "a", quantity: 60 });
		expect(more.ended).toEqual([{ item, quantity: 2 }]);
		const without = changedCart(cart, { itemId: "old", quantity: 0 });
		expect(without.ended).toEqual([]);
		// It was never part of the total.
		expect(shown(without)).toEqual(shown(CART));
	});
});

describe("placesInUse", () => {
	test("counts what is in the cart after its sale ended (#6749)", () => {
		expect(placesInUse(CART)).toBe(3);
		const { item } = line("old", 1, 100);
		expect(placesInUse({ ...CART, ended: [{ item, quantity: 2 }] })).toBe(5);
	});
});

describe("cartWithDrafts", () => {
	test("shows every amount that is not saved yet", () => {
		const drafts = new Map([
			["a", 5],
			["b", 0],
		]);
		const cart = cartWithDrafts(CART, drafts);
		expect(cart && shown(cart)).toEqual({
			count: 5,
			lines: [["a", 5, 500]],
			total: 500,
		});
		expect(cartWithDrafts(undefined, drafts)).toBeUndefined();
	});
});

describe("a voucher in the cart (#202)", () => {
	const voucher = (over: Partial<CartVoucher> = {}): CartVoucher => ({
		code: "HALF",
		discount: 125,
		expiresAt: "2030-01-01T00:00:00.000Z",
		id: "v",
		items: [],
		kind: "percent",
		name: "Half off",
		problem: null,
		value: 50,
		...over,
	});
	const withVoucher = (over?: Partial<CartVoucher>): Cart => {
		const mine = voucher(over);
		return { ...CART, total: CART.total - mine.discount, voucher: mine };
	};

	test("the discount follows the amounts", () => {
		const more = changedCart(withVoucher(), { itemId: "a", quantity: 4 });
		expect(more.voucher?.discount).toBe(225);
		expect(more.total).toBe(225);
	});

	test("it stays, unused, when none of its items is left", () => {
		const cart = withVoucher({
			discount: 100,
			items: [{ id: "a", name: "A" }],
		});
		const without = changedCart(cart, { itemId: "a", quantity: 0 });
		expect(without.voucher).toMatchObject({ discount: 0, problem: "no-match" });
		expect(without.total).toBe(50);
	});

	test("one that stopped working takes nothing off", () => {
		const cart = withVoucher({ discount: 0, problem: "expired" });
		const more = changedCart(cart, { itemId: "a", quantity: 4 });
		expect(more.voucher?.problem).toBe("expired");
		expect(more.total).toBe(450);
	});

	test("the total never goes below nothing", () => {
		const cart = withVoucher({ discount: 250, kind: "fixed", value: 9999 });
		expect(changedCart(cart, { itemId: "a", quantity: 1 }).total).toBe(0);
	});

	test("Max counts the discount in", () => {
		// 2 of "b" cost 100 and the rest 200: half of 300 is what 150 pays for.
		expect(mostInCart(withVoucher(), "b", 150, 50)).toBe(2);
		expect(mostInCart(CART, "b", 300, 50)).toBe(2);
		expect(mostInCart(CART, "b", 10, 50)).toBe(0);
		expect(mostInCart(CART, "b", 1_000_000, 50)).toBe(50);
	});
});

describe("a cart with an item priced in gems (#233)", () => {
	const bare = line("g", 2, 30);
	const gems: CartLine = { ...bare, item: { ...bare.item, currency: "gems" } };
	const cart: Cart = {
		...CART,
		count: 5,
		lines: [...CART.lines, gems],
		otherTotals: [{ amount: 60, currency: "gems" }],
	};

	test("gems have their own total, without the voucher", () => {
		const voucher = {
			discount: 25,
			kind: "percent",
			value: 10,
		} as CartVoucher;
		const more = changedCart(
			{ ...cart, total: 225, voucher },
			{ itemId: "g", quantity: 3 }
		);
		expect(more.otherTotals).toEqual([{ amount: 90, currency: "gems" }]);
		expect(more.total).toBe(225);
		const none = changedCart(cart, { itemId: "g", quantity: 0 });
		expect(none.otherTotals).toBeUndefined();
	});

	test("Max counts the gems of the player, not the credits", () => {
		expect(mostInCart(cart, "g", 100, 50)).toBe(3);
		expect(mostInCart(cart, "b", 300, 50)).toBe(2);
	});

	test("what is missing is named with its currency, credits first", () => {
		const missing = (credits: number, gemsOwned: number) =>
			missingFor(cart, { credits, gems: gemsOwned });
		expect(missing(250, 60)).toBeNull();
		expect(missing(249, 60)).toEqual({ amount: 1, currency: "credits" });
		expect(missing(250, 50)).toEqual({ amount: 10, currency: "gems" });
		expect(missing(0, 0)).toEqual({ amount: 250, currency: "credits" });
		expect(missingFor(cart, undefined)?.currency).toBe("credits");
	});
});
