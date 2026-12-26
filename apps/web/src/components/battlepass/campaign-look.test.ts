/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type {
	BattlepassLevel,
	RewardItem,
} from "@/components/progression/types";
import {
	countRewards,
	headline,
	isBigTier,
	openingTier,
	passProgress,
	passWhen,
	qualityRank,
	tierState,
	tiersWithXp,
	tierWords,
	topRewards,
} from "./campaign-look";

const item = (key: string, quality: string, name = key): RewardItem => ({
	description: "",
	id: key,
	image: `/assets/images/items/${key}.png`,
	key,
	name,
	quality,
});

const levels: BattlepassLevel[] = [
	{ items: [item("badge", "Titanium", "Killing Camp Battle Pass")], level: 1 },
	{
		items: [item("a", "Rare"), item("b", "Epic"), item("c", "Epic")],
		level: 2,
	},
	{ items: [item("d", "Rare"), item("e", "Legendary")], level: 3 },
	{ items: [item("f", "Rare")], level: 4 },
];

describe("qualityRank and headline", () => {
	test("ranks rarities, unknown as Common", () => {
		expect(qualityRank("Rare")).toBeLessThan(qualityRank("Epic"));
		expect(qualityRank("mythic")).toBe(qualityRank("Mythic"));
		expect(qualityRank("Strange")).toBe(0);
	});

	test("a tier leads with its rarest reward, the first on a tie", () => {
		expect(headline(levels[1]?.items ?? [])?.key).toBe("b");
		expect(headline([])).toBeNull();
	});
});

describe("isBigTier", () => {
	test("Legendary or rarer at the head, or the last tier", () => {
		const [one, two, three, four] = levels;
		expect(one && isBigTier(one, 4)).toBe(true);
		expect(two && isBigTier(two, 4)).toBe(false);
		expect(three && isBigTier(three, 4)).toBe(true);
		expect(four && isBigTier(four, 4)).toBe(true);
	});
});

describe("tierState", () => {
	test("signed out is open", () => {
		expect(tierState(3, null)).toBe("open");
	});

	test("earned up to the tier reached, then next, then ahead", () => {
		expect(tierState(2, 2)).toBe("earned");
		expect(tierState(3, 2)).toBe("next");
		expect(tierState(4, 2)).toBe("ahead");
		expect(tierState(1, 0)).toBe("next");
	});
});

describe("openingTier", () => {
	test("opens on the next tier to reach", () => {
		expect(openingTier(levels, 2, 4)).toBe(3);
	});

	test("signed out or finished, opens on the last tier", () => {
		expect(openingTier(levels, null, 4)).toBe(4);
		expect(openingTier(levels, 4, 4)).toBe(4);
	});

	test("falls back to the nearest tier shown", () => {
		const shown = levels.filter((l) => l.level !== 3);
		expect(openingTier(shown, 2, 4)).toBe(2);
		expect(openingTier([], 2, 4)).toBeNull();
	});
});

describe("counts and progress", () => {
	test("counts every reward", () => {
		expect(countRewards(levels)).toBe(7);
	});

	test("progress is a clamped share of the pass", () => {
		expect(passProgress(2, 4)).toBe(50);
		expect(passProgress(9, 4)).toBe(100);
		expect(passProgress(1, 0)).toBe(0);
		expect(tiersWithXp(2, { xp: 40, xpPerLevel: 100 })).toBe(2.4);
		expect(tiersWithXp(2, { xp: 0, xpPerLevel: 100 })).toBe(2);
	});

	test("top rewards: rarest first, one per name (its first tier)", () => {
		const dup = [
			...levels,
			{ items: [item("g", "Titanium", "Killing Camp Battle Pass")], level: 5 },
		];
		expect(topRewards(dup, 3).map((i) => i.key)).toEqual(["badge", "e", "b"]);
	});

	test("top rewards: chests of one name, the best three qualities", () => {
		const chests = [
			"Common",
			"Uncommon",
			"Rare",
			"Common",
			"Epic",
			"Legendary",
		];
		const pass = chests.map((quality, i) => ({
			items: [item(`c${i}`, quality, "Chest")],
			level: i + 1,
		}));
		expect(topRewards(pass, 3).map((i) => i.quality)).toEqual([
			"Legendary",
			"Epic",
			"Rare",
		]);
	});
});

describe("passWhen", () => {
	const now = Date.parse("2026-12-09T00:00:00Z");

	test("an ended pass names its last day", () => {
		expect(
			passWhen(
				{ endsAt: "2018-10-30T00:00:00Z", startsAt: "2018-06-30T00:00:00Z" },
				now
			)
		).toBe("Ended 30 Oct 2018");
	});

	test("a running pass counts down", () => {
		expect(
			passWhen(
				{ endsAt: "2026-12-11T04:00:00Z", startsAt: "2026-12-01T00:00:00Z" },
				now
			)
		).toBe("Ends in 2d 4h");
	});

	test("a pass yet to start names its first day", () => {
		expect(
			passWhen(
				{ endsAt: "2027-02-01T00:00:00Z", startsAt: "2027-01-01T00:00:00Z" },
				now
			)
		).toBe("Starts 1 Jan 2027");
	});
});

describe("tierWords", () => {
	test("tier, state and the reward it leads with", () => {
		const [, two] = levels;
		expect(two && tierWords(two, "earned")).toBe(
			"Tier 2, earned, 3 rewards, led by Epic b"
		);
		expect(two && tierWords(two, "open")).toBe(
			"Tier 2, 3 rewards, led by Epic b"
		);
	});
});
