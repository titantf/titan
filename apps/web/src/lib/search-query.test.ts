/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { listHref, paramOf, searchQueryOf } from "./search-query";

describe("searchQueryOf", () => {
	test("reads ?q= trimmed", () => {
		expect(searchQueryOf({ q: "  medic  " })).toBe("medic");
	});

	test("is empty without the key", () => {
		expect(searchQueryOf({})).toBe("");
		expect(searchQueryOf({ q: undefined })).toBe("");
	});

	test("keeps the first of a repeated key", () => {
		expect(searchQueryOf({ q: ["scout", "spy"] })).toBe("scout");
		expect(searchQueryOf({ q: [] })).toBe("");
	});

	test("reads another key", () => {
		expect(searchQueryOf({ find: "heavy", q: "x" }, "find")).toBe("heavy");
	});
});

describe("listHref", () => {
	test("keeps the set params and drops empty ones", () => {
		// `listHref` keeps the path's literal type for typed routes; the tests
		// compare the strings.
		expect<string>(
			listHref("/lfg", {
				cursor: undefined,
				mode: "mvm",
				q: "medic",
				voice: "",
			})
		).toBe("/lfg?mode=mvm&q=medic");
		expect<string>(listHref("/couples", { page: 2, q: null })).toBe(
			"/couples?page=2"
		);
	});

	test("is the plain path without params", () => {
		expect(listHref("/lfg", {})).toBe("/lfg");
	});

	test("encodes the values", () => {
		expect<string>(listHref("/lfg", { q: "a&b c" })).toBe("/lfg?q=a%26b+c");
	});
});

describe("paramOf", () => {
	test("first value or empty", () => {
		expect(paramOf({ sort: ["oldest", "newest"] }, "sort")).toBe("oldest");
		expect(paramOf({}, "sort")).toBe("");
	});
});
