/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { MarketFilters } from "./filters";
import {
	activeFilterCount,
	browseApiQuery,
	clearedFilters,
	DEFAULT_MARKET_FILTERS,
	isFiltered,
	isPersonal,
	marketFiltersQuery,
	marketViewQuery,
	parseMarketFilters,
	parseMarketView,
	priceCents,
	searchToParams,
} from "./filters";

const filtersWith = (over: Partial<MarketFilters>): MarketFilters => ({
	...DEFAULT_MARKET_FILTERS,
	...over,
});

describe("parseMarketFilters", () => {
	test("an empty link is the default view", () => {
		expect(parseMarketFilters({})).toEqual(DEFAULT_MARKET_FILTERS);
	});

	test("reads every filter", () => {
		expect(
			parseMarketFilters({
				afford: "1",
				max: "10",
				min: "2.50",
				mode: "items",
				page: "3",
				q: "  trail ",
				quality: "Rare",
				sort: "price_asc",
				tradable: "1",
				type: "Name Tag",
			})
		).toEqual({
			afford: true,
			max: "10",
			min: "2.50",
			mode: "items",
			page: 3,
			q: "trail",
			quality: "Rare",
			sort: "price_asc",
			tradable: true,
			type: "Name Tag",
		});
	});

	test("bad values fall back instead of reaching the API", () => {
		expect(
			parseMarketFilters({
				afford: "yes",
				max: "abc",
				min: "-4",
				mode: "gems",
				page: "0",
				sort: "cheapest",
				tradable: "true",
			})
		).toEqual(DEFAULT_MARKET_FILTERS);
		expect(parseMarketFilters({ page: "2.5" }).page).toBe(1);
		expect(parseMarketFilters({ page: "10001" }).page).toBe(1);
		expect(parseMarketFilters({ min: "1e3" }).min).toBe("");
		expect(parseMarketFilters({ max: "1000000.01" }).max).toBe("");
	});

	test("a repeated parameter uses its first value; long text is cut", () => {
		expect(parseMarketFilters({ q: ["hat", "dye"] }).q).toBe("hat");
		expect(parseMarketFilters({ q: "x".repeat(200) }).q).toHaveLength(60);
	});

	test("a minimum above the maximum drops the maximum", () => {
		expect(parseMarketFilters({ max: "5", min: "9" })).toMatchObject({
			max: "",
			min: "9",
		});
	});
});

describe("marketFiltersQuery", () => {
	test("defaults leave the link clean", () => {
		expect(marketFiltersQuery(DEFAULT_MARKET_FILTERS)).toBe("");
	});

	test("round trip through the link", () => {
		const filters = filtersWith({
			afford: true,
			max: "10",
			min: "2.50",
			mode: "credits",
			page: 2,
			q: "name tag",
			quality: "Epic",
			sort: "count",
			tradable: true,
			type: "Trail",
		});
		const qs = marketFiltersQuery(filters);
		expect(
			parseMarketFilters(Object.fromEntries(new URLSearchParams(qs)))
		).toEqual(filters);
	});
});

describe("the whole view in the link", () => {
	const SELL = "0123456789abcdef01234567";

	test("the default link is the Listings tab without a sell dialog", () => {
		const view = parseMarketView({});
		expect(view).toEqual({
			filters: DEFAULT_MARKET_FILTERS,
			sell: "",
			tab: "listings",
		});
		expect(marketViewQuery(view)).toBe("");
	});

	test("tabs, the old mystery box link and unknown tabs", () => {
		expect(parseMarketView({ tab: "mine" }).tab).toBe("mine");
		expect(parseMarketView({ tab: "mysteryboxes" }).tab).toBe("mysteryboxes");
		expect(parseMarketView({ tab: "tf2" }).tab).toBe("tf2");
		expect(parseMarketView({ mysterybox: "" }).tab).toBe("mysteryboxes");
		expect(parseMarketView({ tab: "posts" }).tab).toBe("listings");
	});

	test("sell is only kept when it is an inventory item id", () => {
		expect(parseMarketView({ sell: SELL }).sell).toBe(SELL);
		expect(parseMarketView({ sell: "12" }).sell).toBe("");
		expect(parseMarketView({ sell: `${SELL}"><script>` }).sell).toBe("");
	});

	test("filters are written on the Listings tab only", () => {
		const filters = filtersWith({ q: "hat", type: "Trail" });
		expect(marketViewQuery({ filters, sell: "", tab: "listings" })).toBe(
			"q=hat&type=Trail"
		);
		expect(marketViewQuery({ filters, sell: "", tab: "mine" })).toBe(
			"tab=mine"
		);
		expect(marketViewQuery({ filters, sell: SELL, tab: "listings" })).toBe(
			`sell=${SELL}&q=hat&type=Trail`
		);
	});

	test("round trip through location.search", () => {
		const view = {
			filters: filtersWith({ mode: "items" as const, page: 3, q: "name tag" }),
			sell: SELL,
			tab: "listings" as const,
		};
		const search = `?${marketViewQuery(view)}`;
		expect(parseMarketView(searchToParams(search))).toEqual(view);
		// A repeated parameter keeps its first value, like the server page.
		expect(searchToParams("?q=a&q=b&tab=mine")).toEqual({
			q: "a",
			tab: "mine",
		});
	});
});

describe("priceCents", () => {
	test("dollars as typed to cents", () => {
		expect(priceCents("2.50")).toBe(250);
		expect(priceCents("$1,000")).toBe(100_000);
		expect(priceCents("0")).toBe(0);
	});

	test("empty, malformed or above the limit is no price", () => {
		expect(priceCents("")).toBeUndefined();
		expect(priceCents("  ")).toBeUndefined();
		expect(priceCents("1.999")).toBeUndefined();
		expect(priceCents("1000000.01")).toBeUndefined();
	});
});

describe("browseApiQuery", () => {
	test("the default view asks for the first page, newest first", () => {
		expect(browseApiQuery(DEFAULT_MARKET_FILTERS, { signedIn: false })).toEqual(
			{
				afford: undefined,
				limit: 24,
				maxPrice: undefined,
				minPrice: undefined,
				mode: undefined,
				page: 1,
				q: undefined,
				quality: undefined,
				sort: "recent",
				tradable: undefined,
				type: undefined,
			}
		);
	});

	test("prices travel in cents", () => {
		expect(
			browseApiQuery(filtersWith({ max: "10", min: "2.50" }), {
				signedIn: false,
			})
		).toMatchObject({ maxPrice: 1000, minPrice: 250 });
	});

	test("a crossed range never reaches the API", () => {
		expect(
			browseApiQuery(filtersWith({ max: "5", min: "9" }), { signedIn: true })
		).toMatchObject({ maxPrice: undefined, minPrice: 900 });
	});

	test("the personal filters are only sent for a signed-in viewer", () => {
		const filters = filtersWith({ afford: true, tradable: true });
		expect(browseApiQuery(filters, { signedIn: true })).toMatchObject({
			afford: "1",
			tradable: "1",
		});
		expect(browseApiQuery(filters, { signedIn: false })).toMatchObject({
			afford: undefined,
			tradable: undefined,
		});
	});
});

describe("counting and clearing", () => {
	test("search and sort are not counted as filters", () => {
		expect(activeFilterCount(filtersWith({ q: "hat", sort: "name" }))).toBe(0);
		expect(
			activeFilterCount(
				filtersWith({
					afford: true,
					max: "9",
					min: "1",
					mode: "items",
					quality: "Rare",
					tradable: true,
					type: "Trail",
				})
			)
		).toBe(6);
	});

	test("isFiltered counts the search too; isPersonal only the viewer's filters", () => {
		expect(isFiltered(DEFAULT_MARKET_FILTERS)).toBe(false);
		expect(isFiltered(filtersWith({ sort: "name" }))).toBe(false);
		expect(isFiltered(filtersWith({ q: "hat" }))).toBe(true);
		expect(isFiltered(filtersWith({ type: "Trail" }))).toBe(true);
		expect(isPersonal(filtersWith({ type: "Trail" }))).toBe(false);
		expect(isPersonal(filtersWith({ afford: true }))).toBe(true);
		expect(isPersonal(filtersWith({ tradable: true }))).toBe(true);
	});

	test("clearing keeps only the sort", () => {
		expect(
			clearedFilters(
				filtersWith({ page: 4, q: "hat", sort: "price_desc", type: "Trail" })
			)
		).toEqual(filtersWith({ sort: "price_desc" }));
	});
});
