/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { seasonState } from "./season-state";

const END = "2026-12-31T00:00:00.000Z";
const end = Date.parse(END);

describe("seasonState", () => {
	test("a season runs until its end", () => {
		expect(seasonState({ endsAt: END, status: "active" }, end - 1)).toBe(
			"running"
		);
	});

	test("over but not frozen: the results are still being counted", () => {
		expect(seasonState({ endsAt: END, status: "active" }, end)).toBe(
			"counting"
		);
	});

	test("frozen is final, whatever the clock says", () => {
		expect(seasonState({ endsAt: END, status: "frozen" }, end - 1)).toBe(
			"final"
		);
	});
});
