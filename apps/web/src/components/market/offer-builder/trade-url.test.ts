/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { parseTradeUrl, partnerProblem } from "./trade-url";

describe("a pasted trade URL", () => {
	test("gives the partner and the secret", () => {
		const parts = { partner: "1234", secret: "abCD12" };
		expect(
			parseTradeUrl(" https://titan.tf/trading/new?partner=1234&secret=abCD12 ")
		).toEqual(parts);
		expect(parseTradeUrl("/trading/new?partner=1234&secret=abCD12")).toEqual(
			parts
		);
	});

	test("anything else is not one", () => {
		for (const text of [
			"",
			"A player",
			"https://",
			"https://titan.tf/trading/new?partner=1234",
			"https://steamcommunity.com/tradeoffer/new/?partner=1234&token=abc",
			`https://titan.tf/trading/new?partner=1234&secret=${"a".repeat(65)}`,
		]) {
			expect(parseTradeUrl(text)).toBeNull();
		}
	});
});

describe("a trade partner", () => {
	const partner = { name: "Heavy" };

	test("who can get an offer has no problem", () => {
		expect(partnerProblem({ partner, status: "ok" })).toBeNull();
	});

	test("who cannot says why", () => {
		expect(partnerProblem({ partner, status: "self" })).toContain("yourself");
		expect(partnerProblem({ partner, status: "mismatch" })).toContain(
			"current one"
		);
		expect(partnerProblem({ partner, status: "private" })).toBe(
			"Heavy's inventory is set to private."
		);
	});
});
