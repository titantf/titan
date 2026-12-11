/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { MAP_DEFAULT_SORT, MAP_SEARCH_MAX } from "@hype/contracts/maps-limits";

import {
	apiQuery,
	isFiltered,
	listHref,
	parseListState,
	SORT_LABEL,
	SORT_OPTIONS,
} from "./url-state";

describe("parseListState", () => {
	test("empty params give the default list", () => {
		expect(parseListState({})).toEqual({
			mode: null,
			q: "",
			sort: MAP_DEFAULT_SORT,
		});
	});

	test("reads known values, case-insensitive", () => {
		expect(parseListState({ mode: "KOTH", q: "bad", sort: "Rating" })).toEqual({
			mode: "koth",
			q: "bad",
			sort: "rating",
		});
	});

	test("unknown sort and mode fall back", () => {
		expect(parseListState({ mode: "nope", sort: "hot" })).toEqual({
			mode: null,
			q: "",
			sort: MAP_DEFAULT_SORT,
		});
	});

	test("takes the first of repeated params", () => {
		expect(parseListState({ mode: ["pl", "cp"] }).mode).toBe("pl");
	});

	test("search is trimmed, squeezed and capped", () => {
		expect(parseListState({ q: "  upward   final " }).q).toBe("upward final");
		expect(parseListState({ q: "x".repeat(200) }).q).toHaveLength(
			MAP_SEARCH_MAX
		);
	});
});

describe("hrefs", () => {
	const base = parseListState({});

	test("default state is the bare path", () => {
		expect(listHref(base)).toBe("/maps");
	});

	test("patch adds params and leaves the default sort out", () => {
		expect(listHref(base, { mode: "koth" })).toBe("/maps?mode=koth");
		expect(listHref(base, { q: "dust bowl", sort: "name" })).toBe(
			"/maps?sort=name&q=dust+bowl"
		);
		expect(
			listHref({ mode: "pl", q: "a", sort: "rating" }, { mode: null, q: "" })
		).toBe("/maps?sort=rating");
	});

	test("apiQuery always sends the sort and the cursor when given", () => {
		expect(apiQuery(base)).toEqual({
			cursor: undefined,
			mode: undefined,
			q: undefined,
			sort: "played",
		});
		expect(apiQuery({ mode: "cp", q: "gr", sort: "newest" }, "abc")).toEqual({
			cursor: "abc",
			mode: "cp",
			q: "gr",
			sort: "newest",
		});
	});
});

describe("labels", () => {
	test("isFiltered", () => {
		expect(isFiltered(parseListState({ sort: "name" }))).toBe(false);
		expect(isFiltered(parseListState({ q: "x" }))).toBe(true);
		expect(isFiltered(parseListState({ mode: "cp" }))).toBe(true);
	});

	test("every sort has a label and a menu slot", () => {
		expect(SORT_OPTIONS.map((s) => SORT_LABEL[s])).toEqual([
			"Most played",
			"Top rated",
			"Newest",
			"Players now",
			"A to Z",
		]);
	});
});
