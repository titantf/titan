// The casino, crates and arcade are 18+ on the web: for a player who said
// they are under 18 (useFlags reads `minor` from useIsMinor) the Arcade menu
// entry with every game under it, the Giveaways entry and the landing's
// "Risk it" chapter are hidden. The pages themselves 404 in
// app/(site)/arcade/layout.tsx.
import { describe, expect, test } from "bun:test";

import { isAdult, isAgeConfirmed, isMinor } from "@hype/contracts/age";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";

import { visibleChapters } from "@/components/landing/chapters";
import { isNavVisible, navGroups } from "@/config/nav";

const entry = (href: string) =>
	navGroups.flatMap((g) => g.items).find((i) => i.href === href);
const arcadeEntry = entry("/arcade");
const giveawaysEntry = entry("/arcade/giveaways");

describe("arcade 18+ rule on the web", () => {
	test("the Arcade menu entry (and every game under it) is hidden for minors", () => {
		expect(arcadeEntry?.adultOnly).toBe(true);
		const adult = { ...defaultFeatureFlags(), minor: false };
		expect(arcadeEntry && isNavVisible(arcadeEntry, null, adult)).toBe(true);
		const minor = { ...adult, minor: true };
		expect(arcadeEntry && isNavVisible(arcadeEntry, null, minor)).toBe(false);
		expect(
			arcadeEntry && isNavVisible(arcadeEntry, { role: "admin" }, minor)
		).toBe(false);
	});

	test("the Giveaways entry follows its page: hidden for minors (#1523)", () => {
		const adult = { ...defaultFeatureFlags(), minor: false };
		expect(giveawaysEntry && isNavVisible(giveawaysEntry, null, adult)).toBe(
			true
		);
		const minor = { ...adult, minor: true };
		expect(giveawaysEntry && isNavVisible(giveawaysEntry, null, minor)).toBe(
			false
		);
	});

	test("the landing leaves out the arcade chapter for a minor", () => {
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
