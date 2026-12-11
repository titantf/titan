/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { SEARCH_MIN, searchReady, searchResults } from "./site-search";
import type { SearchSection } from "./types";

const hit = (id: string) => ({ href: `/u/${id}`, id, title: id });
const section = (key: string, ids: string[]): SearchSection => ({
	items: ids.map(hit),
	key,
	title: key,
});

describe("searchReady", () => {
	test("sends a query from SEARCH_MIN characters on", () => {
		expect(SEARCH_MIN).toBe(3);
		expect(searchReady("lu")).toBe(false);
		expect(searchReady("lum")).toBe(true);
		expect(searchReady("")).toBe(false);
	});
});

describe("searchResults", () => {
	test("keeps only sections with results, in the server's order", () => {
		const out = searchResults("lumen", [
			section("players", ["a", "b"]),
			section("servers", []),
			section("items", ["c"]),
		]);
		expect(out.sections.map((s) => s.key)).toEqual(["players", "items"]);
	});

	test("total counts every result of every kept section", () => {
		const out = searchResults("lumen", [
			section("players", ["a", "b"]),
			section("servers", []),
			section("items", ["c"]),
			section("forum", ["d", "e", "f"]),
		]);
		expect(out.total).toBe(6);
	});

	test("no answer yet is no results", () => {
		expect(searchResults("lumen", undefined)).toEqual({
			sections: [],
			total: 0,
		});
	});

	test("a query too short shows nothing, even with an older answer held", () => {
		expect(searchResults("lu", [section("players", ["a"])])).toEqual({
			sections: [],
			total: 0,
		});
	});

	test("every section empty is no results", () => {
		expect(
			searchResults("zzzz", [section("players", []), section("items", [])])
		).toEqual({ sections: [], total: 0 });
	});
});
