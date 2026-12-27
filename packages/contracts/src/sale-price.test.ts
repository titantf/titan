import { describe, expect, test } from "bun:test";

import { ignoresSale, priceOnSale } from "./sale-price";

/** `Store_UnitPrice` (titan-store/globals.sp), split so it fits 32 bits. */
const inGame = (price: number, sale: number): number => {
	const keep = 10_000 - Math.round(sale * 10_000);
	return (
		Math.floor(price / 10_000) * keep +
		Math.floor(((price % 10_000) * keep + 5000) / 10_000)
	);
};

describe("priceOnSale", () => {
	test("takes the sale off and rounds a half up", () => {
		expect(priceOnSale(1000, 0.25)).toBe(750);
		expect(priceOnSale(300, 0.5)).toBe(150);
		expect(priceOnSale(45, 0.3)).toBe(32);
		expect(priceOnSale(1, 0.6)).toBe(0);
	});

	test("no sale leaves the price alone, a full one takes it all", () => {
		expect(priceOnSale(499, 0)).toBe(499);
		expect(priceOnSale(499, Number.NaN)).toBe(499);
		expect(priceOnSale(499, 1)).toBe(0);
	});

	test("the game asks for the same price at every percent", () => {
		const prices = [1, 5, 45, 99, 150, 499, 4550, 99_999, 100_000_000];
		for (const price of prices) {
			for (let percent = 0; percent <= 100; percent += 1) {
				const sale = percent / 100;
				expect(priceOnSale(price, sale)).toBe(inGame(price, sale));
			}
		}
	});
});

test("only what is always sold at the full price ignores a sale", () => {
	for (const name of ["Item_Gift5", "Item_Plus30", "Item_CheatCode_Fly"]) {
		expect(ignoresSale(name)).toBe(true);
	}
	for (const name of ["Item_ExpPack1", "Item_Giftapult", "Item_Nuke", ""]) {
		expect(ignoresSale(name)).toBe(false);
	}
	// The slug of a mini hat, not a gift card.
	expect(ignoresSale("gifting_man")).toBe(false);
});
