/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	bestOf,
	dealMs,
	planReveal,
	rarityRank,
	revealTier,
	SOLO_FLIPS,
	sortForReveal,
} from "./types";

const q = (quality: string, key = quality) => ({ key, quality });

/** A big haul: one Exotic, a Rare every ninth card, the rest Common. */
function haulQuality(i: number): string {
	if (i === 7) {
		return "Exotic";
	}
	return i % 9 === 0 ? "Rare" : "Common";
}

describe("rarity", () => {
	test("ranks follow the ladder; unknown counts as Common", () => {
		expect(rarityRank("Common")).toBe(0);
		expect(rarityRank("legendary")).toBe(rarityRank("Legendary"));
		expect(rarityRank("Titanium")).toBeGreaterThan(rarityRank("Sacred"));
		expect(rarityRank("Nope")).toBe(0);
		expect(rarityRank(null)).toBe(0);
	});

	test("tiers: low to Rare, high Epic to Mythic, top Sacred and up", () => {
		expect(revealTier("Rare")).toBe(0);
		expect(revealTier("Epic")).toBe(1);
		expect(revealTier("Mythic")).toBe(1);
		expect(revealTier("Sacred")).toBe(2);
		expect(revealTier("Titanium")).toBe(2);
		expect(revealTier(undefined)).toBe(0);
	});
});

describe("sortForReveal", () => {
	test("ascending, best last, stable within a rarity", () => {
		const items = [
			q("Legendary", "a"),
			q("Common", "b"),
			q("Sacred", "c"),
			q("Common", "d"),
			q("Rare", "e"),
		];
		expect(sortForReveal(items).map((i) => i.key)).toEqual([
			"b",
			"d",
			"e",
			"a",
			"c",
		]);
		// The input is left alone.
		expect(items.at(0)?.key).toBe("a");
	});

	test("bestOf is the rarest (the last of equals, as it comes out last)", () => {
		expect(
			bestOf([q("Epic", "x"), q("Mythic", "y"), q("Mythic", "z")])?.key
		).toBe("z");
		expect(bestOf([])).toBeNull();
	});
});

describe("planReveal", () => {
	test("empty haul settles at once", () => {
		expect(planReveal([]).settleAt).toBe(0);
	});

	test("a small haul turns one by one, in time order", () => {
		const plan = planReveal(["Common", "Rare", "Epic"]);
		expect(plan.bulk).toBe(0);
		expect(plan.solo).toHaveLength(3);
		const times = plan.solo.map((s) => s.flipAt);
		expect([...times].sort((a, b) => a - b)).toEqual(times);
		expect(times[0]).toBe(dealMs(3));
		expect(plan.settleAt).toBeGreaterThan(times.at(-1) ?? 0);
	});

	test("rarer cards are held lit before they turn; common ones are not", () => {
		const plan = planReveal(["Common", "Epic", "Sacred"]);
		expect(plan.solo[0]?.chargeAt).toBe(-1);
		const [, epic, sacred] = plan.solo;
		expect(epic && epic.flipAt - epic.chargeAt).toBeGreaterThan(0);
		expect(sacred && sacred.flipAt - sacred.chargeAt).toBeGreaterThan(
			epic ? epic.flipAt - epic.chargeAt : 0
		);
	});

	test("a top-tier finish is admired longer", () => {
		const low = planReveal(["Common", "Rare"]);
		const top = planReveal(["Common", "Titanium"]);
		const lowHold = low.settleAt - (low.solo.at(-1)?.flipAt ?? 0);
		const topHold = top.settleAt - (top.solo.at(-1)?.flipAt ?? 0);
		expect(topHold).toBeGreaterThan(lowHold);
	});

	test(`past ${SOLO_FLIPS} cards the commonest ripple over together first`, () => {
		const qualities = sortForReveal(
			Array.from({ length: 200 }, (_, i) => q(haulQuality(i), String(i)))
		).map((i) => i.quality);
		const plan = planReveal(qualities);
		expect(plan.bulk).toBe(200 - SOLO_FLIPS);
		expect(plan.solo).toHaveLength(SOLO_FLIPS);
		expect(plan.rippleStep).toBeGreaterThanOrEqual(6);
		// The ripple is quick, then the solo flips start after it.
		const rippleEnd = plan.bulkAt + plan.bulk * plan.rippleStep;
		expect(rippleEnd - plan.bulkAt).toBeLessThan(1500);
		expect(plan.solo[0]?.flipAt).toBeGreaterThan(rippleEnd);
		// The whole thing stays watchable.
		expect(plan.settleAt).toBeLessThan(14_000);
	});

	test("the calm version is short and has no held beats", () => {
		const plan = planReveal(["Common", "Epic", "Sacred"], { calm: true });
		expect(plan.rippleStep).toBe(0);
		expect(plan.bulk).toBe(2);
		expect(plan.solo.every((s) => s.chargeAt === -1)).toBe(true);
		expect(plan.settleAt).toBeLessThanOrEqual(1000);
	});
});
