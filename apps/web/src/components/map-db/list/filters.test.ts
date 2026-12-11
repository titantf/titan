/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { chipModes, countAll, resultsLabel } from "./filters";

describe("mode chips", () => {
	test("most maps first, other last, picked mode kept at 0", () => {
		const counts = [
			{ count: 5, mode: "other" as const },
			{ count: 1, mode: "cp" as const },
			{ count: 2, mode: "koth" as const },
			{ count: 0, mode: "pl" as const },
		];
		expect(chipModes(counts, null).map((c) => c.mode)).toEqual([
			"koth",
			"cp",
			"other",
		]);
		expect(chipModes(counts, "mvm").map((c) => c.mode)).toEqual([
			"koth",
			"cp",
			"mvm",
			"other",
		]);
		expect(countAll(counts)).toBe(8);
	});
});

describe("resultsLabel", () => {
	test("plain, by mode, by search, both", () => {
		expect(resultsLabel(1214, { mode: null, q: "" })).toBe("1,214 maps");
		expect(resultsLabel(30, { mode: "koth", q: "" })).toBe(
			"30 King of the Hill maps"
		);
		expect(resultsLabel(3, { mode: null, q: "bad" })).toBe(
			"3 maps match “bad”"
		);
		expect(resultsLabel(1, { mode: "pl", q: "up" })).toBe(
			"1 Payload map matches “up”"
		);
		expect(resultsLabel(0, { mode: null, q: "zz" })).toBe("0 maps match “zz”");
	});
});
