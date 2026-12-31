/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	cutWords,
	listHref,
	paramOf,
	searchQueryOf,
	wholeQueryOf,
} from "./search-query";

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

describe("wholeQueryOf", () => {
	test("takes every value along, also a repeated key", () => {
		expect(wholeQueryOf({ tab: "inventory" })).toBe("?tab=inventory");
		expect(wholeQueryOf({ q: "a hat", type: ["one", "two"] })).toBe(
			"?q=a+hat&type=one&type=two"
		);
	});

	test("is empty without a query", () => {
		expect(wholeQueryOf({})).toBe("");
		expect(wholeQueryOf({ tab: undefined })).toBe("");
	});
});

describe("cutWords", () => {
	test("keeps short words and cuts long ones", () => {
		expect(cutWords("medic", 64)).toBe("medic");
		expect(cutWords("a".repeat(70), 64)).toBe("a".repeat(64));
	});

	test("never leaves half an emoji", () => {
		const cut = cutWords(`${"a".repeat(63)}😀`, 64);
		expect(cut).toBe("a".repeat(63));
		expect(() => encodeURIComponent(cut)).not.toThrow();
		expect(cutWords(`${"a".repeat(62)}😀b`, 64)).toBe(`${"a".repeat(62)}😀`);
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
