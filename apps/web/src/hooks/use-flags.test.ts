import { describe, expect, test } from "bun:test";

import { isNavVisible, navGroups } from "@/config/nav";

import { withFlagDefaults } from "./use-flags";

const OFF = {
	challenges: false,
	fortune: false,
	hudBuilder: true,
	wardrobe: false,
};
const ON = {
	challenges: false,
	fortune: false,
	hudBuilder: true,
	wardrobe: true,
};

const wardrobeEntry = navGroups
	.flatMap((g) => g.items)
	.flatMap((i) => i.children ?? [])
	.find((c) => c.href === "/wardrobe");

describe("feature flags on the web", () => {
	test("the API answer overlays the registry defaults", () => {
		expect(withFlagDefaults(undefined)).toEqual({
			challenges: false,
			fortune: false,
			hudBuilder: true,
			wardrobe: true,
		});
		expect(
			withFlagDefaults({ fortune: true, hudBuilder: false, wardrobe: false })
		).toEqual({
			challenges: false,
			fortune: true,
			hudBuilder: false,
			wardrobe: false,
		});
		// Unknown keys and non-boolean values are ignored.
		expect(
			withFlagDefaults({ nope: true, wardrobe: "no" } as unknown as {
				wardrobe: boolean;
			})
		).toEqual({
			challenges: false,
			fortune: false,
			hudBuilder: true,
			wardrobe: true,
		});
	});

	test("the Wardrobe nav entry follows the wardrobe flag", () => {
		expect(wardrobeEntry?.flag).toBe("wardrobe");
		if (!wardrobeEntry) {
			return;
		}
		expect(isNavVisible(wardrobeEntry, null)).toBe(true);
		expect(isNavVisible(wardrobeEntry, null, ON)).toBe(true);
		expect(isNavVisible(wardrobeEntry, null, OFF)).toBe(false);
		expect(isNavVisible(wardrobeEntry, { role: "root" }, OFF)).toBe(false);
	});
});
