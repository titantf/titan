import { describe, expect, test } from "bun:test";

import {
	defaultFeatureFlags,
	FEATURE_FLAG_KEYS,
	FEATURE_FLAGS,
	flagNeedsServer,
	isFeatureFlagKey,
	overlayFeatureFlags,
	unansweredFeatureFlags,
} from "./flag-registry";

describe("feature flag registry", () => {
	test("the Wardrobe is registered and on by default", () => {
		expect(FEATURE_FLAG_KEYS).toContain("wardrobe");
		expect(FEATURE_FLAGS.wardrobe.default).toBe(true);
		expect(defaultFeatureFlags()).toEqual({
			arcade: true,
			challenges: false,
			exchangeWithdrawals: true,
			fortune: false,
			hudBuilder: true,
			legendsHunt: false,
			wardrobe: true,
		});
	});

	test("Challenges is registered and ships switched off", () => {
		expect(FEATURE_FLAG_KEYS).toContain("challenges");
		expect(FEATURE_FLAGS.challenges.default).toBe(false);
	});

	test("an API answer overlays the defaults; anything else is ignored", () => {
		expect(overlayFeatureFlags(null)).toEqual(defaultFeatureFlags());
		expect(overlayFeatureFlags("nope")).toEqual(defaultFeatureFlags());
		expect(
			overlayFeatureFlags({ challenges: true, nope: true, wardrobe: "no" })
		).toEqual({ ...defaultFeatureFlags(), challenges: true });
	});

	test("Fort Fortune is registered and off by default", () => {
		expect(FEATURE_FLAG_KEYS).toContain("fortune");
		expect(FEATURE_FLAGS.fortune.default).toBe(false);
	});

	test("a flag that needs the server's setup is off until the API answers", () => {
		expect(flagNeedsServer("hudBuilder")).toBe(true);
		expect(flagNeedsServer("wardrobe")).toBe(false);
		expect(unansweredFeatureFlags()).toEqual({
			arcade: true,
			challenges: false,
			exchangeWithdrawals: true,
			fortune: false,
			hudBuilder: false,
			legendsHunt: false,
			wardrobe: true,
		});
	});

	test("the casino, crates and arcade kill switch ships on", () => {
		expect(FEATURE_FLAG_KEYS).toContain("arcade");
		expect(FEATURE_FLAGS.arcade.default).toBe(true);
	});

	test("every flag has a description", () => {
		for (const key of FEATURE_FLAG_KEYS) {
			expect(FEATURE_FLAGS[key].description.length).toBeGreaterThan(10);
		}
	});

	test("unknown keys and prototype names are not flags", () => {
		expect(isFeatureFlagKey("wardrobe")).toBe(true);
		expect(isFeatureFlagKey("nope")).toBe(false);
		expect(isFeatureFlagKey("toString")).toBe(false);
		expect(isFeatureFlagKey("__proto__")).toBe(false);
		expect(isFeatureFlagKey(1)).toBe(false);
	});
});
