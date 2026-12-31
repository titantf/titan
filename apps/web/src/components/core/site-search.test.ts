/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	missedSections,
	SEARCH_MIN,
	searchReady,
	searchResults,
} from "@/components/core/site-search";
import type { SearchSection } from "@/components/core/types";

const hit = (id: string) => ({ href: `/u/${id}`, id, title: id });
const section = (key: string, ids: string[]): SearchSection => ({
	items: ids.map(hit),
	key,
	title: key,
});

describe("searchReady", () => {
	test("sends a query from SEARCH_MIN characters on", () => {
		expect(SEARCH_MIN).toBe(2);
		expect(searchReady("l")).toBe(false);
		expect(searchReady("lu")).toBe(true);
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
		expect(searchResults("l", [section("players", ["a"])])).toEqual({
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

describe("missedSections", () => {
	const sections: SearchSection[] = [
		section("Players", []),
		{ ...section("Forum", []), failed: true },
	];

	test("names what could not be searched, not what has no results", () => {
		expect(missedSections("lumen", sections)).toEqual(["Forum"]);
	});

	test("nothing before an answer, or for a query too short", () => {
		expect(missedSections("lumen", undefined)).toEqual([]);
		expect(missedSections("l", sections)).toEqual([]);
	});
});
