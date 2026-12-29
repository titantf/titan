import { describe, expect, test } from "bun:test";

import {
	filterByWords,
	hasAllWords,
	SEARCH_QUERY_MAX,
	searchWords,
	splitMatches,
} from "./search-words";

describe("searchWords", () => {
	test("distinct lower-case words, at most six, from the first 64 characters", () => {
		expect(searchWords("  Medic   FIX medic ")).toEqual(["medic", "fix"]);
		expect(searchWords("a b c d e f g h")).toEqual([
			"a",
			"b",
			"c",
			"d",
			"e",
			"f",
		]);
		expect(searchWords(`${"x".repeat(SEARCH_QUERY_MAX)} tail`)).toEqual([
			"x".repeat(SEARCH_QUERY_MAX),
		]);
		expect(searchWords(undefined)).toEqual([]);
		expect(searchWords("   ")).toEqual([]);
	});
});

describe("hasAllWords and filterByWords", () => {
	const rows = ["Christmas update", "Medic fixes", "Trading changes for medic"];

	test("every word, any order, part of a word counts", () => {
		expect(hasAllWords("Christmas update", ["chris"])).toBe(true);
		expect(hasAllWords("Medic fixes", ["fix", "medic"])).toBe(true);
		expect(hasAllWords("Medic fixes", ["medic", "trade"])).toBe(false);
	});

	test("an empty query keeps every row, in order", () => {
		expect(filterByWords(rows, "", (r) => r)).toEqual(rows);
		expect(filterByWords(rows, "MEDIC", (r) => r)).toEqual([
			"Medic fixes",
			"Trading changes for medic",
		]);
		expect(filterByWords(rows, "medic trad", (r) => r)).toEqual([
			"Trading changes for medic",
		]);
	});
});

describe("splitMatches", () => {
	test("marks every hit, merges overlaps, keeps the text intact", () => {
		const parts = splitMatches("Medic medicine", ["medic", "dici"]);
		expect(parts).toEqual([
			{ hit: true, text: "Medic medici" },
			{ hit: false, text: "ne" },
		]);
		expect(parts.map((p) => p.text).join("")).toBe("Medic medicine");
	});

	test("a phrase is one hit, words that stand apart are not", () => {
		expect(splitMatches("New Year 2027", ["new", "year", "2027"])).toEqual([
			{ hit: true, text: "New Year 2027" },
		]);
		expect(splitMatches(" New big Year ", ["new", "year"])).toEqual([
			{ hit: false, text: " " },
			{ hit: true, text: "New" },
			{ hit: false, text: " big " },
			{ hit: true, text: "Year" },
			{ hit: false, text: " " },
		]);
	});

	test("no words or a length-changing lower case: one plain part", () => {
		expect(splitMatches("Patch 2.1", [])).toEqual([
			{ hit: false, text: "Patch 2.1" },
		]);
		expect(splitMatches("İstanbul", ["stan"])).toEqual([
			{ hit: false, text: "İstanbul" },
		]);
		expect(splitMatches("", ["x"])).toEqual([]);
	});
});
