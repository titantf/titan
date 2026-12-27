import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import {
	changedCurrency,
	changedPrice,
	giftsWithNewPrice,
	withNewPrice,
} from "./price-changed";
import type { ShopItem } from "./types";

const item: ShopItem = {
	description: "",
	featured: false,
	id: "a",
	image: "",
	legacyId: null,
	name: "Hat",
	previewable: false,
	price: 1000,
	quality: "Rare",
	sale: 0.25,
	salePrice: 750,
	type: "Consumable",
};

describe("a price that changed under an open item", () => {
	test("the refusal names the price; other errors do not", () => {
		const refusal = (code: string) =>
			new ApiError(409, code, "No", { currency: "credits", price: 1000 });
		expect(changedPrice(refusal("PRICE_CHANGED"))).toBe(1000);
		expect(changedPrice(refusal("INSUFFICIENT_FUNDS"))).toBeNull();
		expect(changedPrice(new Error("offline"))).toBeNull();
	});

	test("a deal that ended shows the full price and no badge", () => {
		expect(withNewPrice(item, 1000)).toMatchObject({
			price: 1000,
			sale: 0,
			salePrice: 1000,
		});
	});

	test("in the gift shop only the refused item gets the new price (#2218)", () => {
		const shop = {
			cheatcodes: [{ ...item, id: "b" }],
			exppacks: [item],
			giftcards: [],
			plus: [],
		};
		expect(giftsWithNewPrice(shop, "a", 1200)).toEqual({
			...shop,
			exppacks: [withNewPrice(item, 1200)],
		});
	});

	test("a smaller sale keeps its badge; a raised price has none", () => {
		expect(withNewPrice(item, 900).sale).toBeCloseTo(0.1);
		expect(withNewPrice(item, 1200)).toMatchObject({
			price: 1200,
			sale: 0,
			salePrice: 1200,
		});
	});

	test("an item that costs gems now shows gems, without a badge (#233)", () => {
		const refusal = new ApiError(409, "PRICE_CHANGED", "No", {
			currency: "gems",
			price: 40,
		});
		expect(changedCurrency(refusal)).toBe("gems");
		expect(changedCurrency(new Error("offline"))).toBe("credits");
		const inGems = withNewPrice(item, 40, "gems");
		expect(inGems).toMatchObject({
			currency: "gems",
			price: 40,
			sale: 0,
			salePrice: 40,
		});
		expect(withNewPrice(inGems, 1000).currency).toBeUndefined();
	});
});
