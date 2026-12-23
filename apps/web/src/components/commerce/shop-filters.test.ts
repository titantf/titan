/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	DEFAULT_SHOP_FILTERS,
	isFrontPage,
	kindParam,
	listsCatalogue,
	lookItemId,
	lookParam,
	namesCategory,
	parseShopFilters,
	SITE_LOOK_CATEGORY,
	SITE_SHELF_HREF,
	shopFiltersQuery,
	shopItemsQuery,
	siteShopHref,
} from "./shop-filters";

describe("shop search without a category (#646)", () => {
	test("a search with no category looks through every category", () => {
		expect(parseShopFilters({ q: "Larper" }).category).toBe("Any");
	});
	test("browsing with no search still opens on the default", () => {
		expect(parseShopFilters({}).category).toBe(DEFAULT_SHOP_FILTERS.category);
	});
	test("a chosen category stays with a search", () => {
		expect(
			parseShopFilters({ category: "Name Tag", q: "Larper" }).category
		).toBe("Name Tag");
	});
	test("the URL round-trips: Any is implied, the default is written", () => {
		const any = { ...DEFAULT_SHOP_FILTERS, category: "Any", search: "Larper" };
		expect(shopFiltersQuery(any)).toBe("q=Larper");
		const chosen = { ...DEFAULT_SHOP_FILTERS, search: "Larper" };
		const qs = shopFiltersQuery(chosen);
		expect(qs).toBe("category=Consumable&q=Larper");
		const back = Object.fromEntries(new URLSearchParams(qs));
		expect(parseShopFilters(back).category).toBe("Consumable");
		expect(shopFiltersQuery(DEFAULT_SHOP_FILTERS)).toBe("");
	});
});

describe("the front page (#1423)", () => {
	test("only plain /shop opens it", () => {
		expect(isFrontPage({})).toBe(true);
		expect(isFrontPage({ utm_source: "discord" })).toBe(true);
		for (const params of [
			{ category: "Consumable" },
			{ item: "000000000000000000000000" },
			{ kind: "hat" },
			{ look: "flair:hat-party" },
			{ order: "3" },
			{ page: "2" },
			{ q: "Larper" },
		]) {
			expect(isFrontPage(params)).toBe(false);
		}
	});
	test("a picked default category is written, and opens the grid again", () => {
		const qs = shopFiltersQuery(DEFAULT_SHOP_FILTERS, null, null, true);
		expect(qs).toBe("category=Consumable");
		const back = Object.fromEntries(new URLSearchParams(qs));
		expect(isFrontPage(back)).toBe(false);
		expect(namesCategory(back)).toBe(true);
		expect(parseShopFilters(back)).toEqual(DEFAULT_SHOP_FILTERS);
	});
	test("a category the shop does not have is not a choice", () => {
		expect(namesCategory({})).toBe(false);
		expect(namesCategory({ category: "No such category" })).toBe(false);
	});
});

describe("the Site Look category (#1140, #1335)", () => {
	test("is a catalogue category; only its Titan+ perks are not", () => {
		const filters = parseShopFilters({ category: SITE_LOOK_CATEGORY });
		expect(filters.category).toBe(SITE_LOOK_CATEGORY);
		expect(listsCatalogue(filters)).toBe(true);
		expect(listsCatalogue(filters, "hat")).toBe(true);
		expect(listsCatalogue(filters, "plus")).toBe(false);
		expect(listsCatalogue(DEFAULT_SHOP_FILTERS, "plus")).toBe(true);
		expect(listsCatalogue(DEFAULT_SHOP_FILTERS)).toBe(true);
		expect(listsCatalogue({ category: "Any" })).toBe(true);
	});
	test("the category's old name still opens it", () => {
		expect(parseShopFilters({ category: "Site look" }).category).toBe(
			SITE_LOOK_CATEGORY
		);
	});
	test("the kind goes to the API, in this category only", () => {
		const filters = parseShopFilters({ category: SITE_LOOK_CATEGORY });
		expect(shopItemsQuery(filters, "hat")).toMatchObject({ kind: "hat" });
		expect(shopItemsQuery(filters)).not.toHaveProperty("kind");
		expect(shopItemsQuery(DEFAULT_SHOP_FILTERS, "hat")).not.toHaveProperty(
			"kind"
		);
		expect(kindParam({ kind: "no-such-kind" })).toBeNull();
		expect(kindParam({ kind: "plus" })).toBe("plus");
	});
	test("a look names its shop item; a perk has none", () => {
		expect(lookItemId("flair:hat-party")).toBe("4300");
		expect(lookItemId("wardrobe:stance-1")).toBe("4500");
		expect(lookItemId("plus:trails")).toBeNull();
		expect(lookItemId("flair:hat-crown")).toBeNull();
		expect(lookItemId(null)).toBeNull();
	});
	test("an item's link opens the shelf with that item, and round-trips", () => {
		const href = siteShopHref("wardrobe:taunt-kazotsky");
		expect(href.startsWith("/shop?")).toBe(true);
		const params = Object.fromEntries(
			new URL(href, "https://titan.tf").searchParams
		);
		const filters = parseShopFilters(params);
		expect(filters.category).toBe(SITE_LOOK_CATEGORY);
		expect(lookParam(params)).toBe("wardrobe:taunt-kazotsky");
		const qs = shopFiltersQuery(filters, lookParam(params));
		const back = Object.fromEntries(new URLSearchParams(qs));
		expect(back).toEqual(params);
	});
	test("the kind round-trips, and only in this category (#933)", () => {
		const params = { category: SITE_LOOK_CATEGORY, kind: "hat" };
		const filters = parseShopFilters(params);
		expect(kindParam(params)).toBe("hat");
		const back = new URLSearchParams(
			shopFiltersQuery(filters, null, kindParam(params))
		);
		expect(Object.fromEntries(back)).toEqual(params);
		expect(shopFiltersQuery(DEFAULT_SHOP_FILTERS, null, "hat")).toBe("");
		expect(kindParam({})).toBeNull();
	});
	test("a look param without a category still opens it", () => {
		expect(parseShopFilters({ look: "flair:hat-party" }).category).toBe(
			SITE_LOOK_CATEGORY
		);
		expect(lookParam({})).toBeNull();
		expect(lookParam({ look: "" })).toBeNull();
	});
	test("the category link opens it", () => {
		const params = Object.fromEntries(
			new URL(SITE_SHELF_HREF, "https://titan.tf").searchParams
		);
		expect(parseShopFilters(params).category).toBe(SITE_LOOK_CATEGORY);
	});
});
