import { describe, expect, test } from "bun:test";
import {
	defaultFeatureFlags,
	FEATURE_FLAG_KEYS,
	type FeatureFlags,
} from "@hype/contracts/flag-registry";

import { isNavVisible, navGroups } from "@/config/nav";

import { withFlagDefaults } from "./use-flags";

const navItems = navGroups.flatMap((g) => g.items);
const contractsEntry = navItems.find((i) => i.href === "/contracts");

describe("feature flags on the web", () => {
	test("the API answer overlays the registry defaults", () => {
		const defaults = defaultFeatureFlags();
		expect(withFlagDefaults(undefined)).toEqual(defaults);
		for (const key of FEATURE_FLAG_KEYS) {
			const flipped = { ...defaults, [key]: !defaults[key] };
			expect(withFlagDefaults(flipped)).toEqual(flipped);
		}
		// Unknown keys and non-boolean values are ignored.
		const odd: Record<string, unknown> = { nope: true };
		for (const key of FEATURE_FLAG_KEYS) {
			odd[key] = "yes";
		}
		expect(withFlagDefaults(odd as unknown as FeatureFlags)).toEqual(defaults);
	});

	test("one Contracts entry with its tabs, no Challenges entry (#62)", () => {
		expect(navItems.map((i) => i.href)).not.toContain("/challenges");
		expect(contractsEntry?.children?.map((c) => c.href)).toEqual(
			expect.arrayContaining([
				"/contracts/daily",
				"/contracts/campaign",
				"/contracts/community",
				"/contracts/team",
				"/contracts/bounties",
			])
		);
		if (!contractsEntry) {
			return;
		}
		expect(isNavVisible(contractsEntry, null, withFlagDefaults(null))).toBe(
			true
		);
	});

	test("the Wardrobe sits in the Loadout, not in the nav on its own", () => {
		const hrefs = navGroups
			.flatMap((g) => g.items)
			.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
		expect(hrefs).not.toContain("/wardrobe");
		expect(hrefs).toContain("/loadout");
	});
});
