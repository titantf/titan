/// <reference types="bun" />

import { expect, test } from "bun:test";

import { plusPrice } from "./plus-price";

const cardPlan = {
	amountCents: 239,
	currency: "USD",
	interval: "month",
	intervalCount: 1,
};

test("names the card price only to a player who can pay by card now", () => {
	expect(plusPrice({ cardPlan, checkoutAvailable: true }, false)).toBe(
		"$2.39 per month"
	);
	const keys = "1 TF2 key per month";
	expect(plusPrice({ cardPlan, checkoutAvailable: true }, true)).toBe(keys);
	expect(plusPrice({ cardPlan, checkoutAvailable: false }, false)).toBe(keys);
	expect(plusPrice({ cardPlan: null, checkoutAvailable: false }, false)).toBe(
		keys
	);
	expect(plusPrice(undefined, false)).toBeNull();
});
