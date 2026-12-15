// The casino, crates and arcade kill switch on the web: off (or a player who
// said they are under 18, for whom useFlags reads `arcade` off) hides the
// Arcade menu entry with every game under it and the landing's "Risk it"
// chapter. The pages themselves 404 in app/(site)/arcade/layout.tsx.
import { describe, expect, test } from "bun:test";

import { isAdult, isAgeConfirmed, isMinor } from "@hype/contracts/age";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";

import { visibleChapters } from "@/components/landing/chapters";
import { isNavVisible, navGroups } from "@/config/nav";

const arcadeEntry = navGroups
	.flatMap((g) => g.items)
	.find((i) => i.href === "/arcade");

describe("arcade kill switch on the web", () => {
	test("the Arcade menu entry (and every game under it) follows the switch", () => {
		expect(arcadeEntry?.flag).toBe("arcade");
		const on = defaultFeatureFlags();
		expect(on.arcade).toBe(true);
		expect(arcadeEntry && isNavVisible(arcadeEntry, null, on)).toBe(true);
		const off = { ...on, arcade: false };
		expect(arcadeEntry && isNavVisible(arcadeEntry, null, off)).toBe(false);
		expect(
			arcadeEntry && isNavVisible(arcadeEntry, { role: "admin" }, off)
		).toBe(false);
	});

	test("the landing leaves out the arcade chapter while it is off", () => {
		expect(visibleChapters(true).map((c) => c.id)).toContain("risk-it");
		expect(visibleChapters(true, false).map((c) => c.id)).toEqual([
			"play",
			"earn",
			"belong",
		]);
	});
});

describe("age brackets", () => {
	test("who may use the site, and who sees the 18+ features", () => {
		expect(
			[null, "under16", "16plus", "under18", "18plus"].map(isAgeConfirmed)
		).toEqual([false, false, true, true, true]);
		expect(
			[null, "under16", "16plus", "under18", "18plus"].map(isMinor)
		).toEqual([false, true, false, true, false]);
		expect([null, "16plus", "under18", "18plus"].map(isAdult)).toEqual([
			false,
			false,
			false,
			true,
		]);
	});
});
