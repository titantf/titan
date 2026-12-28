/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import { LEGACY_BADGE_TITAN2 } from "@hype/contracts/flair-catalog";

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
	shopFiltersOn,
	shopFiltersQuery,
	shopItemHref,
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
	test("a look names its item; a perk and a medal have none", () => {
		expect(lookItemId("flair:hat-party")).toBe("4300");
		expect(lookItemId("wardrobe:stance-1")).toBe("4500");
		expect(lookItemId("plus:trails")).toBeNull();
		expect(lookItemId("flair:hat-crown")).toBe("4396");
		expect(lookItemId(`flair:${LEGACY_BADGE_TITAN2}`)).toBeNull();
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
	test("Poses, its two groups, and the old kinds as one of them (#1968)", () => {
		const looks = parseShopFilters({ category: SITE_LOOK_CATEGORY });
		for (const [asked, kind] of [
			["pose", "pose"],
			["still", "still"],
			["moving", "moving"],
			["stance", "still"],
			["taunt", "moving"],
			["avatar", "moving"],
		] as const) {
			expect(kindParam({ kind: asked })).toBe(kind);
			expect(shopItemsQuery(looks, kind)).toMatchObject({ kind });
			expect(shopFiltersQuery(looks, null, kind)).toContain(`kind=${kind}`);
		}
		expect(kindParam({ category: "Site Look.taunt" })).toBe("pose");
		expect(shopItemsQuery(DEFAULT_SHOP_FILTERS, "still")).not.toHaveProperty(
			"kind"
		);
	});
	test("a look param without a category still opens it", () => {
		expect(parseShopFilters({ look: "flair:hat-party" }).category).toBe(
			SITE_LOOK_CATEGORY
		);
		expect(lookParam({})).toBeNull();
		expect(lookParam({ look: "" })).toBeNull();
	});
	test("profile themes are a kind of it, also by their old links (#1781)", () => {
		for (const category of ["Profile Theme", "profile theme"]) {
			const old = { category };
			expect(parseShopFilters(old).category).toBe(SITE_LOOK_CATEGORY);
			expect(kindParam(old)).toBe("theme");
			const qs = shopFiltersQuery(parseShopFilters(old), null, kindParam(old));
			expect(Object.fromEntries(new URLSearchParams(qs))).toEqual({
				category: SITE_LOOK_CATEGORY,
				kind: "theme",
			});
		}
		expect(kindParam({ category: SITE_LOOK_CATEGORY })).toBeNull();
		expect(parseShopFilters({ look: "flair:theme-titan" }).category).toBe(
			SITE_LOOK_CATEGORY
		);
		expect(lookItemId("flair:theme-titan")).not.toBeNull();
	});
	test("tools and Paint Cans are kinds of Consumable, also by their old links (#1829)", () => {
		for (const [category, kind] of [
			["Strangifier", "tool"],
			["naming tag", "tool"],
			["Paint Can", "paint"],
		] as const) {
			const old = { category };
			const filters = parseShopFilters(old);
			expect(filters.category).toBe("Consumable");
			expect(namesCategory(old)).toBe(true);
			expect(kindParam(old)).toBe(kind);
			expect(shopItemsQuery(filters, kindParam(old))).toMatchObject({
				category: "Consumable",
				kind,
			});
		}
		const qs = shopFiltersQuery(DEFAULT_SHOP_FILTERS, null, "tool", true);
		const back = Object.fromEntries(new URLSearchParams(qs));
		expect(back).toEqual({ category: "Consumable", kind: "tool" });
		expect(kindParam(back)).toBe("tool");
		// A kind of another category is not sent or written.
		const looks = parseShopFilters({ category: SITE_LOOK_CATEGORY });
		expect(shopItemsQuery(looks, "tool")).not.toHaveProperty("kind");
		expect(
			shopItemsQuery({ ...looks, category: "Any" }, "tool")
		).not.toHaveProperty("kind");
	});
	test("the link of a shop item opens that item (#1781)", () => {
		const legacyId = Number(lookItemId("flair:theme-titan"));
		expect(shopItemHref({ id: "a1", legacyId })).toBe(
			siteShopHref("flair:theme-titan")
		);
		expect(shopItemHref({ id: "a1", legacyId: 12 })).toBe("/shop?item=a1");
		expect(shopItemHref({ id: "a1", legacyId: null })).toBe("/shop?item=a1");
	});
	test("the category link opens it", () => {
		const params = Object.fromEntries(
			new URL(SITE_SHELF_HREF, "https://titan.tf").searchParams
		);
		expect(parseShopFilters(params).category).toBe(SITE_LOOK_CATEGORY);
	});
});

describe("the count on the Filters button", () => {
	test("is nothing for the default and for a search in every category", () => {
		expect(shopFiltersOn(DEFAULT_SHOP_FILTERS.category, false)).toBe(0);
		expect(shopFiltersOn(parseShopFilters({ q: "hat" }).category, false)).toBe(
			0
		);
	});
	test("is one for a chosen category or only the favourites", () => {
		expect(shopFiltersOn(SITE_LOOK_CATEGORY, false)).toBe(1);
		expect(shopFiltersOn("Any", true)).toBe(1);
	});
});
