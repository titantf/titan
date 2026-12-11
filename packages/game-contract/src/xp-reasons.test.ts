// `defineXpReasons` through the two tables that use it (declaring test-only
// reasons would add them to the shared catalogue of this test run).
import { describe, expect, it } from "bun:test";

import { ECONOMY_XP_REASONS, SEASONAL_XP_REASONS, XP_MILLI } from "./index";

describe("defineXpReasons", () => {
	it("caps are base milli-XP times the rates", () => {
		expect(XP_MILLI).toBe(1000);
		expect(SEASONAL_XP_REASONS.escaped).toMatchObject({
			capPerDay: 3_000_000,
			capPerMinute: 50_000,
		});
		expect(SEASONAL_XP_REASONS.pageCollected).toMatchObject({
			capPerDay: 8_000_000,
			capPerMinute: 40_000,
		});
		// 0.1 XP rounds up to 100 milli-XP.
		expect(ECONOMY_XP_REASONS.pinKnocked).toMatchObject({
			capPerDay: 5_000_000,
			capPerMinute: 12_000,
		});
	});

	it("describes the base XP, with the optional note", () => {
		expect(SEASONAL_XP_REASONS.escaped.description).toBe(
			"Slender Fortress: escaped as RED. Base 50 XP."
		);
		expect(SEASONAL_XP_REASONS.tribute).toMatchObject({
			capPerDay: 200_000,
			capPerMinute: 2000,
			description:
				"Rick May: paid tribute (taunt) at a soldier statue. Base 0.1 XP (100 milli-XP).",
		});
	});

	it("declares one reason per base key, in key order, for the domain", () => {
		expect(Object.keys(SEASONAL_XP_REASONS)).toEqual([
			"escaped",
			"pageCollected",
			"tribute",
		]);
		expect(SEASONAL_XP_REASONS.tribute).toMatchObject({
			domain: "presentation-gamemodes",
			reason: "tribute",
		});
		expect(ECONOMY_XP_REASONS.kill.domain).toBe("economy");
	});
});
