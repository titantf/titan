// Item prices as text, and what a side of a trade comes to (#1375).
import { describe, expect, test } from "bun:test";

import {
	formatScrap,
	formatScrapShort,
	type ItemPrice,
	totalPrice,
} from "./item-price";

/** 56 refined for a key. */
const KEY_SCRAP = 504;

const price = (scrap: number): ItemPrice => ({
	gems: scrap * 100,
	keyScrap: KEY_SCRAP,
	listings: 12,
	scrap,
	source: "listings",
});

describe("a price as text", () => {
	test("says keys and refined, and leaves out what is zero", () => {
		expect(formatScrap(2 * KEY_SCRAP + 12, KEY_SCRAP)).toBe("2 keys, 1.33 ref");
		expect(formatScrap(KEY_SCRAP, KEY_SCRAP)).toBe("1 key");
		expect(formatScrap(18, KEY_SCRAP)).toBe("2 ref");
	});

	test("knows half a scrap, the price of a weapon", () => {
		expect(formatScrap(0.5, KEY_SCRAP)).toBe("0.05 ref");
	});

	test("is one amount when it has to be short", () => {
		expect(formatScrapShort(KEY_SCRAP * 2.5, KEY_SCRAP)).toBe("2.5 keys");
		expect(formatScrapShort(KEY_SCRAP, KEY_SCRAP)).toBe("1 key");
		expect(formatScrapShort(KEY_SCRAP - 1, KEY_SCRAP)).toBe("55.88 ref");
		expect(formatScrapShort(KEY_SCRAP * 1200.4, KEY_SCRAP)).toBe("1,200 keys");
	});
});

describe("the total of a side", () => {
	test("counts every item of a stack", () => {
		expect(
			totalPrice([
				{ price: price(9), quantity: 3 },
				{ price: price(4.5), quantity: 1 },
			])
		).toEqual({ gems: 3150, keyScrap: KEY_SCRAP, scrap: 31.5, unpriced: 0 });
	});

	test("says how many items it leaves out", () => {
		expect(
			totalPrice([
				{ quantity: 2 },
				{ price: price(9), quantity: 1 },
				{ quantity: 1 },
			])
		).toEqual({ gems: 900, keyScrap: KEY_SCRAP, scrap: 9, unpriced: 3 });
	});

	test("is nothing when no item has a price", () => {
		expect(totalPrice([{ quantity: 2 }])).toBeNull();
		expect(totalPrice([])).toBeNull();
	});
});
