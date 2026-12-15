import { describe, expect, test } from "bun:test";

import { isNavVisible, navGroups } from "@/config/nav";

import { withFlagDefaults } from "./use-flags";

const OFF = {
	arcade: true,
	challenges: false,
	exchangeWithdrawals: true,
	fortune: false,
	hudBuilder: true,
	legendsHunt: false,
	wardrobe: false,
};

const challengesEntry = navGroups
	.flatMap((g) => g.items)
	.find((i) => i.href === "/challenges");

describe("feature flags on the web", () => {
	test("the API answer overlays the registry defaults", () => {
		expect(withFlagDefaults(undefined)).toEqual({
			arcade: true,
			challenges: false,
			exchangeWithdrawals: true,
			fortune: false,
			hudBuilder: true,
			legendsHunt: false,
			wardrobe: true,
		});
		expect(
			withFlagDefaults({ fortune: true, hudBuilder: false, wardrobe: false })
		).toEqual({
			arcade: true,
			challenges: false,
			exchangeWithdrawals: true,
			fortune: true,
			hudBuilder: false,
			legendsHunt: false,
			wardrobe: false,
		});
		// Unknown keys and non-boolean values are ignored.
		expect(
			withFlagDefaults({ nope: true, wardrobe: "no" } as unknown as {
				wardrobe: boolean;
			})
		).toEqual({
			arcade: true,
			challenges: false,
			exchangeWithdrawals: true,
			fortune: false,
			hudBuilder: true,
			legendsHunt: false,
			wardrobe: true,
		});
	});

	test("the Challenges nav entry follows the challenges flag", () => {
		expect(challengesEntry?.flag).toBe("challenges");
		if (!challengesEntry) {
			return;
		}
		const on = { ...OFF, challenges: true };
		expect(isNavVisible(challengesEntry, null, on)).toBe(true);
		expect(isNavVisible(challengesEntry, null, OFF)).toBe(false);
		expect(isNavVisible(challengesEntry, { role: "root" }, OFF)).toBe(false);
	});

	test("the Wardrobe sits in the Loadout, not in the nav on its own", () => {
		const hrefs = navGroups
			.flatMap((g) => g.items)
			.flatMap((i) => [i.href, ...(i.children ?? []).map((c) => c.href)]);
		expect(hrefs).not.toContain("/wardrobe");
		expect(hrefs).toContain("/loadout");
	});
});
