/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	NEWS_FILTER_DEFAULTS,
	NEWS_SORT_OPTIONS,
	newsSortOf,
	postSortOf,
	postSortOptions,
	VIEW_RESET,
} from "./news-filters";

describe("news manager filters", () => {
	test("only patch notes can be sorted by version", () => {
		expect(postSortOptions("blog").map((o) => o.value)).toEqual([
			"newest",
			"oldest",
			"title",
			"views",
		]);
		expect(postSortOptions("patches").map((o) => o.label)).toEqual([
			"Newest first",
			"Oldest first",
			"Title A to Z",
			"Most viewed",
			"Version, highest first",
		]);
	});

	test("an unknown order in the address falls back to the default", () => {
		expect(postSortOf("blog", "")).toBe("newest");
		expect(postSortOf("blog", "views")).toBe("views");
		expect(postSortOf("blog", "version")).toBe("newest");
		expect(postSortOf("patches", "version")).toBe("version");
		expect(postSortOf("patches", "random")).toBe("newest");
		expect(newsSortOf("")).toBeNull();
		expect(newsSortOf("random")).toBeNull();
		expect(newsSortOf("ending")).toBe("ending");
	});

	test("in-game news orders have plain labels", () => {
		expect(NEWS_SORT_OPTIONS).toEqual([
			{ label: "Ends soonest", value: "ending" },
			{ label: "Starts soonest", value: "starting" },
			{ label: "Newest first", value: "newest" },
		]);
	});

	test("changing the view resets every filter of the view it leaves", () => {
		const viewFilters = Object.keys(NEWS_FILTER_DEFAULTS).filter(
			(key) => key !== "view"
		);
		expect(Object.keys(VIEW_RESET).sort()).toEqual(viewFilters.sort());
	});
});
