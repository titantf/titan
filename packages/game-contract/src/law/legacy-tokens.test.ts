import { describe, expect, it } from "bun:test";

import {
	numberArg,
	parseCompare,
	parseMatchMarkers,
	stripSideSuffixes,
} from "./legacy-tokens";

describe("parseCompare", () => {
	it("maps the e|m|l flags to eq, gte, lte", () => {
		expect(parseCompare("10", "e")).toEqual({ op: "eq", value: 10 });
		expect(parseCompare(" 2.5 ", " m ")).toEqual({ op: "gte", value: 2.5 });
		expect(parseCompare("0", "l")).toEqual({ op: "lte", value: 0 });
	});

	it("is null for an unknown flag or a value that is not a number", () => {
		expect(parseCompare("10", "q")).toBeNull();
		expect(parseCompare("10", undefined)).toBeNull();
		expect(parseCompare("abc", "e")).toBeNull();
		expect(parseCompare("Infinity", "e")).toBeNull();
	});

	it("reads a missing value as 0, like Number('')", () => {
		expect(parseCompare(undefined, "e")).toEqual({ op: "eq", value: 0 });
	});
});

describe("numberArg", () => {
	it("reads numbers and falls back to 0", () => {
		expect(numberArg("4")).toBe(4);
		expect(numberArg(undefined)).toBe(0);
		expect(numberArg("")).toBe(0);
		expect(numberArg("x")).toBe(0);
	});
});

describe("stripSideSuffixes", () => {
	it("drops every !NOT and !ENEMY and trims", () => {
		expect(stripSideSuffixes(" weapon!ENEMY!NOT ")).toBe("weapon");
		expect(stripSideSuffixes("18!NOT!NOT")).toBe("18");
		expect(stripSideSuffixes("scout!SELF")).toBe("scout!SELF");
		expect(stripSideSuffixes(undefined)).toBe("");
	});
});

describe("parseMatchMarkers", () => {
	it("reads # as case-sensitive and * as contains, and strips both", () => {
		expect(parseMatchMarkers("*bo#")).toEqual({
			caseSensitive: true,
			match: "contains",
			text: "bo",
		});
		expect(parseMatchMarkers(" pl_upward ")).toEqual({
			caseSensitive: false,
			match: "exact",
			text: "pl_upward",
		});
		expect(parseMatchMarkers("*#").text).toBe("");
	});
});
