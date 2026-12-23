/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { inventoryCategories } from "./category-url";
import { countedCategories } from "./type-counts";

const facets = {
	locked: 2,
	qualities: [],
	tradable: 3,
	types: [
		{ count: 3, value: "Trail" },
		{ count: 2, value: "Medal" },
	],
};

describe("the counts on the inventory's type chips", () => {
	test("types with items come first, the empty ones after", () => {
		const { categories, counts } = countedCategories(
			inventoryCategories(false),
			facets
		);
		expect(categories.slice(0, 3)).toEqual(["Any", "Trail", "Medal"]);
		expect(categories).toHaveLength(inventoryCategories(false).length);
		expect(counts).toMatchObject({ Any: 5, Badge: 0, Medal: 2, Trail: 3 });
	});

	test("Cosmetics stays in front, without a count", () => {
		const { categories, counts } = countedCategories(
			inventoryCategories(true),
			facets
		);
		expect(categories.slice(0, 3)).toEqual(["Any", "Cosmetics", "Trail"]);
		expect(counts).not.toHaveProperty("Cosmetics");
	});

	test("nothing moves while the counts are loading", () => {
		const all = inventoryCategories(true);
		expect(countedCategories(all, undefined)).toEqual({ categories: all });
	});
});
