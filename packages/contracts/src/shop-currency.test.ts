import { describe, expect, test } from "bun:test";

import { losesPrice, shopAmountsText, shopAmountText } from "./shop-currency";

describe("shop currencies (#233)", () => {
	test("amounts name their currency", () => {
		expect(shopAmountText("credits", 1250)).toBe("$12.50");
		expect(shopAmountText("gems", 1200)).toBe("1,200 gems");
		expect(shopAmountText("gems", 1)).toBe("1 gem");
		expect(
			shopAmountsText([
				{ amount: 1250, currency: "credits" },
				{ amount: 3, currency: "gems" },
			])
		).toBe("$12.50 and 3 gems");
	});

	test("an edit that takes the credits price or the last price away", () => {
		const free = { currencyPrice: 0, price: 0 };
		const credits = { currencyPrice: 0, price: 500 };
		const gems = { currencyPrice: 20, price: 0 };
		expect(losesPrice(credits, free)).toBe(true);
		expect(losesPrice(credits, gems)).toBe(true);
		expect(losesPrice(gems, free)).toBe(true);
		expect(losesPrice(gems, { ...gems, currencyPrice: 5 })).toBe(false);
		expect(losesPrice(gems, credits)).toBe(false);
		expect(losesPrice(free, free)).toBe(false);
	});
});
