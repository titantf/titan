/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	claimableTiers,
	formatCountdown,
	isComplete,
	isMilestone,
	lockedTiers,
	REWARD_MARK,
	rewardAmount,
	rewardState,
	rippleDelays,
	tierLabel,
	tierProgress,
	tierStep,
	unlocksOnPurchase,
	xpToNext,
} from "./pass-look";
import type { PassData, PassTier } from "./types";

function makePass(over: Partial<PassData> = {}): PassData {
	const reached = over.tier ?? 17;
	const premium = over.premium ?? false;
	const tiers: PassTier[] = Array.from({ length: 50 }, (_, i) => {
		const tier = i + 1;
		return {
			claimedFree: tier <= reached,
			claimedPremium: premium && tier <= reached,
			free:
				tier % 2 === 0
					? { kind: "credits", name: "500 credits", amount: 500 }
					: null,
			premium: { kind: "flair", name: "Party Hat", quality: "Rare" },
			tier,
		};
	});
	return {
		premium,
		premiumPriceCredits: 1200,
		season: {
			endsAt: "2027-01-01T00:00:00.000Z",
			name: "December 2026",
			number: 1,
			startsAt: "2026-12-01T00:00:00.000Z",
		},
		tier: reached,
		tiers,
		viaTitanPlus: false,
		xpIntoTier: 1550,
		xpPerTier: 2500,
		...over,
	};
}

const row = (pass: PassData, tier: number) => {
	const r = pass.tiers[tier - 1];
	if (!r) {
		throw new Error(`no tier ${tier}`);
	}
	return r;
};

describe("progress", () => {
	test("percent into the tier", () => {
		expect(tierProgress(makePass())).toBe(62);
		expect(tierProgress(makePass({ xpIntoTier: 0 }))).toBe(0);
		expect(tierProgress(makePass({ xpIntoTier: 9999 }))).toBe(100);
		expect(tierProgress(makePass({ xpIntoTier: -5 }))).toBe(0);
		expect(tierProgress(makePass({ xpPerTier: 0 }))).toBe(0);
	});

	test("a finished pass is full and needs nothing", () => {
		const done = makePass({ tier: 50, xpIntoTier: 0 });
		expect(isComplete(done)).toBe(true);
		expect(tierProgress(done)).toBe(100);
		expect(xpToNext(done)).toBe(0);
	});

	test("xp to next tier", () => {
		expect(xpToNext(makePass())).toBe(950);
		expect(xpToNext(makePass({ xpIntoTier: 2499.2 }))).toBe(1);
	});

	test("the line is filled up to the XP earned", () => {
		const at = (tier: number, here: number | null, share = 0.62) => {
			const step = tierStep(tier, here, 50, share);
			return [step.state, step.before, step.after];
		};
		expect(at(16, 17)).toEqual(["done", 1, 1]);
		expect(at(17, 17)).toEqual(["current", 1, 0.62]);
		expect(at(18, 17)).toEqual(["next", 0.62, 0]);
		expect(at(19, 17)).toEqual(["next", 0, 0]);
		expect(at(1, 0)).toEqual(["current", null, 0]);
		expect(at(1, null)).toEqual(["next", null, 0]);
		expect(at(50, 50)).toEqual(["done", 1, null]);
		expect(tierStep(17, 17, 50, 0.62, true).state).toBe("done");
	});
});

describe("reward states", () => {
	test("free rewards: claimed when reached, upcoming after, empty without one", () => {
		const pass = makePass();
		expect(rewardState(pass, row(pass, 16), "free")).toBe("claimed");
		expect(rewardState(pass, row(pass, 17), "free")).toBe("empty");
		expect(rewardState(pass, row(pass, 18), "free")).toBe("upcoming");
	});

	test("premium rewards are locked without premium, reached or not", () => {
		const pass = makePass();
		expect(rewardState(pass, row(pass, 3), "premium")).toBe("locked");
		expect(rewardState(pass, row(pass, 30), "premium")).toBe("locked");
		expect(lockedTiers(pass)).toHaveLength(50);
	});

	test("with premium, reached rewards pay and later ones wait", () => {
		const pass = makePass({ premium: true });
		expect(rewardState(pass, row(pass, 17), "premium")).toBe("claimed");
		expect(rewardState(pass, row(pass, 18), "premium")).toBe("upcoming");
		expect(lockedTiers(pass)).toEqual([]);
	});

	test("claimable means reached and not paid yet", () => {
		const pass = makePass({ premium: true });
		const tiers = pass.tiers.map((r) =>
			r.tier === 4 ? { ...r, claimedPremium: false } : r
		);
		expect(claimableTiers({ ...pass, tiers })).toEqual([4]);
		expect(claimableTiers(pass)).toEqual([]);
	});

	test("buying late unlocks every premium tier already reached", () => {
		const pass = makePass();
		expect(unlocksOnPurchase(pass)).toEqual(
			Array.from({ length: 17 }, (_, i) => i + 1)
		);
		expect(unlocksOnPurchase(makePass({ premium: true }))).toEqual([]);
		expect(unlocksOnPurchase(makePass({ tier: 0 }))).toEqual([]);
	});
});

describe("REWARD_MARK", () => {
	test("every state with a card has its own short word", () => {
		const { empty, ...marks } = REWARD_MARK;
		const words = Object.values(marks);
		expect(empty).toBe("");
		expect(new Set(words).size).toBe(words.length);
		for (const word of words) {
			expect(word.length).toBeGreaterThan(0);
			expect(word.length).toBeLessThanOrEqual(7);
		}
	});
});

describe("milestones", () => {
	test("every tenth tier up to 50", () => {
		const all = Array.from({ length: 60 }, (_, i) => i).filter(isMilestone);
		expect(all).toEqual([10, 20, 30, 40, 50]);
		expect(isMilestone(10.5)).toBe(false);
	});
});

describe("countdown", () => {
	const now = Date.parse("2026-12-18T20:00:00.000Z");
	test("days and hours, hours and minutes, minutes", () => {
		expect(formatCountdown("2027-01-01T00:00:00.000Z", now)).toBe("13d 4h");
		expect(formatCountdown("2026-12-19T01:20:00.000Z", now)).toBe("5h 20m");
		expect(formatCountdown("2026-12-18T20:03:30.000Z", now)).toBe("3m");
		expect(formatCountdown("2026-12-18T20:00:10.000Z", now)).toBe("1m");
	});
	test("null once over or unreadable", () => {
		expect(formatCountdown("2026-12-18T20:00:00.000Z", now)).toBeNull();
		expect(formatCountdown("not a date", now)).toBeNull();
	});
});

describe("ripple", () => {
	test("steady steps, kept near a second", () => {
		expect(rippleDelays(0)).toEqual([]);
		expect(rippleDelays(3)).toEqual([0, 55, 110]);
		const long = rippleDelays(50);
		expect(long).toHaveLength(50);
		expect(long.at(-1)).toBeLessThanOrEqual(1000);
	});
});

describe("labels", () => {
	test("say the tier, whether reached and both rewards", () => {
		const pass = makePass();
		expect(tierLabel(pass, row(pass, 16))).toBe(
			"Tier 16 of 50, done, free reward 500 credits, claimed, premium reward Party Hat, locked"
		);
		expect(tierLabel(pass, row(pass, 17))).toBe(
			"Tier 17 of 50, done, you are here, no free reward, premium reward Party Hat, locked"
		);
		expect(tierLabel(makePass({ premium: true }), row(pass, 20))).toBe(
			"Tier 20 of 50, not reached, milestone, free reward 500 credits, premium reward Party Hat"
		);
	});
});

describe("the amount on a currency reward's card", () => {
	test("credits and XP boosts show their amount over the unit", () => {
		expect(rewardAmount({ amount: 500, kind: "credits" })).toEqual({
			unit: "Credits",
			value: "500",
		});
		expect(rewardAmount({ amount: 10, kind: "xpBoost" })).toEqual({
			unit: "XP boost",
			value: "+10%",
		});
	});

	test("items, and currency without an amount, show their name", () => {
		expect(rewardAmount({ amount: 1, kind: "crate" })).toBeNull();
		expect(rewardAmount({ kind: "credits" })).toBeNull();
	});
});
