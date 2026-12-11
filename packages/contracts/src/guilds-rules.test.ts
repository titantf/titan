/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	capFor,
	contractProgress,
	countedPart,
	countsForGuild,
	goalSize,
	guildLevel,
	headToHead,
	medalFor,
	minimumFor,
	NEW_MEMBER_WAIT_MS,
	nextMedal,
	nextUnlock,
	pairRivals,
	percentOf,
	placesMoved,
	qualifies,
	rewardUpTo,
	scaledGoal,
	shelfSlots,
	UNLOCKS,
	weekScore,
	xpForLevel,
} from "./guilds-rules";

describe("contract maths", () => {
	test("the minimum is 2% of the goal, at least 1", () => {
		expect(minimumFor(300)).toBe(6);
		expect(minimumFor(60)).toBe(2);
		expect(minimumFor(10)).toBe(1);
		expect(minimumFor(3_000_000)).toBe(60_000);
	});

	test("one member counts up to 20% of the goal", () => {
		expect(capFor(300)).toBe(60);
		expect(countedPart(74, 300)).toBe(60);
		expect(countedPart(22.9, 300)).toBe(22);
		expect(countedPart(-5, 300)).toBe(0);
	});

	test("one player cannot carry a contract: alone they stop at 20%", () => {
		expect(contractProgress([1_000_000], 300)).toBe(60);
		expect(medalFor(contractProgress([1_000_000], 300), 300)).toBeNull();
	});

	test("gold needs at least eight members, silver five, bronze three", () => {
		const full = (n: number) => contractProgress(new Array(n).fill(999), 300);
		expect(medalFor(full(2), 300)).toBeNull();
		expect(medalFor(full(3), 300)).toBe("bronze");
		expect(medalFor(full(5), 300)).toBe("silver");
		expect(medalFor(full(7), 300)).toBe("silver");
		expect(medalFor(full(8), 300)).toBe("gold");
	});

	test("the shared bar adds every member's counted part", () => {
		expect(contractProgress([22, 74, 41, 33], 300)).toBe(22 + 60 + 41 + 33);
	});

	test("medals sit at 50, 100 and 150 percent, edges included", () => {
		expect(medalFor(149, 300)).toBeNull();
		expect(medalFor(150, 300)).toBe("bronze");
		expect(medalFor(299, 300)).toBe("bronze");
		expect(medalFor(300, 300)).toBe("silver");
		expect(medalFor(450, 300)).toBe("gold");
		expect(medalFor(10, 0)).toBeNull();
	});

	test("the next medal and what is missing", () => {
		expect(nextMedal(214, 300)).toEqual({ medal: "silver", missing: 86 });
		expect(nextMedal(0, 300)).toEqual({ medal: "bronze", missing: 150 });
		expect(nextMedal(450, 300)).toBeNull();
	});

	test("the bar never runs past gold", () => {
		expect(percentOf(900, 300)).toBe(150);
		expect(percentOf(150, 300)).toBe(50);
		expect(percentOf(5, 0)).toBe(0);
	});

	test("rewards need the minimum", () => {
		expect(qualifies(5, 300)).toBe(false);
		expect(qualifies(6, 300)).toBe(true);
	});

	test("each medal pays on top of the ones before", () => {
		const rewards = {
			bronze: { battlepassXp: 100, credits: 500, guildXp: 200 },
			gold: { battlepassXp: 300, credits: 1500, guildXp: 500 },
			silver: { battlepassXp: 200, credits: 1000, guildXp: 300 },
		};
		expect(rewardUpTo(rewards, null).credits).toBe(0);
		expect(rewardUpTo(rewards, "silver")).toEqual({
			battlepassXp: 300,
			credits: 1500,
			guildXp: 500,
		});
		expect(rewardUpTo(rewards, "gold").guildXp).toBe(1000);
	});

	test("goals are sized for 5 to 15 members", () => {
		expect(goalSize(1)).toBe(5);
		expect(goalSize(9)).toBe(9);
		expect(goalSize(50)).toBe(15);
		expect(scaledGoal(20, 23)).toBe(300);
		expect(scaledGoal(20, 3)).toBe(100);
		expect(scaledGoal(200_000, 50)).toBe(3_000_000);
		// A 50-member guild gets the same goal as a 15-member one.
		expect(scaledGoal(4, 50)).toBe(scaledGoal(4, 15));
	});
});

describe("weekly score", () => {
	test("only the best 15 members count", () => {
		const fifty = Array.from({ length: 50 }, (_, i) => 1000 - i * 10);
		const { counted, cut, score } = weekScore(fifty);
		expect(counted).toBe(15);
		expect(cut).toBe(860);
		expect(score).toBe(fifty.slice(0, 15).reduce((a, b) => a + b, 0));
	});

	test("size alone does not win", () => {
		const big = weekScore(new Array(50).fill(100)).score;
		const small = weekScore(new Array(15).fill(120)).score;
		expect(small).toBeGreaterThan(big);
	});

	test("members without points are not counted", () => {
		expect(weekScore([500, 0, 0, 200])).toEqual({
			counted: 2,
			cut: 200,
			score: 700,
		});
		expect(weekScore([])).toEqual({ counted: 0, cut: 0, score: 0 });
	});
});

describe("joining mid-week", () => {
	const joined = Date.UTC(2026, 11, 2, 10);
	test("a new member's points start after 24 hours", () => {
		expect(countsForGuild(joined, joined + 3_600_000)).toBe(false);
		expect(countsForGuild(joined, joined + NEW_MEMBER_WAIT_MS - 1)).toBe(false);
		expect(countsForGuild(joined, joined + NEW_MEMBER_WAIT_MS)).toBe(true);
	});
});

describe("levels", () => {
	test("each level needs 1,000 XP more than the one before", () => {
		expect(xpForLevel(1)).toBe(1000);
		expect(guildLevel(0)).toEqual({ into: 0, level: 1, need: 1000 });
		expect(guildLevel(999).level).toBe(1);
		expect(guildLevel(1000)).toEqual({ into: 0, level: 2, need: 2000 });
		expect(guildLevel(18_900)).toEqual({ into: 3900, level: 6, need: 6000 });
		expect(guildLevel(21_550).level).toBe(7);
	});

	test("the level stops at 30", () => {
		expect(guildLevel(10_000_000)).toEqual({ into: 0, level: 30, need: 0 });
	});

	test("unlocks are looks, in level order", () => {
		const levels = UNLOCKS.map((u) => u.level);
		expect(levels).toEqual([...levels].sort((a, b) => a - b));
		expect(nextUnlock(6)?.label).toBe("Gold banner trim");
		expect(nextUnlock(30)).toBeNull();
		for (const u of UNLOCKS) {
			expect(["pattern", "shelf", "tag", "trim"]).toContain(u.kind);
		}
	});

	test("the shelf grows with the level", () => {
		expect(shelfSlots(1)).toBe(6);
		expect(shelfSlots(4)).toBe(7);
		expect(shelfSlots(9)).toBe(8);
		expect(shelfSlots(20)).toBe(10);
	});
});

describe("rival matching", () => {
	const f = (
		id: string,
		average: number,
		active: number,
		lastRivalId?: string
	) => ({
		active,
		average,
		id,
		lastRivalId,
	});

	test("pairs the closest guilds and never one guild twice", () => {
		const { alone, pairs } = pairRivals([
			f("a", 60_000, 20),
			f("b", 58_000, 19),
			f("c", 30_000, 9),
			f("d", 29_000, 10),
		]);
		expect(pairs).toEqual([
			["a", "b"],
			["c", "d"],
		]);
		expect(alone).toEqual([]);
	});

	test("prefers a guild with a similar number of active members", () => {
		const { pairs } = pairRivals([
			f("a", 50_000, 15),
			f("big", 49_000, 45),
			f("same", 48_500, 15),
			f("d", 47_000, 44),
		]);
		expect(pairs).toContainEqual(["a", "same"]);
		expect(pairs).toContainEqual(["big", "d"]);
	});

	test("not the same rival two weeks in a row", () => {
		const { pairs } = pairRivals([
			f("a", 50_000, 15, "b"),
			f("b", 49_900, 15, "a"),
			f("c", 46_000, 15),
			f("d", 45_000, 15),
		]);
		expect(pairs).toContainEqual(["a", "c"]);
		expect(pairs).toContainEqual(["b", "d"]);
	});

	test("no rival far outside the score band, none for idle guilds", () => {
		const { alone, pairs } = pairRivals([
			f("strong", 80_000, 30),
			f("weak", 20_000, 12),
			f("idle", 40_000, 0),
		]);
		expect(pairs).toEqual([]);
		expect(alone.sort()).toEqual(["idle", "strong", "weak"]);
	});

	test("an odd guild is left without a rival", () => {
		const { alone, pairs } = pairRivals([
			f("a", 10_000, 8),
			f("b", 9800, 8),
			f("c", 9700, 8),
		]);
		expect(pairs).toHaveLength(1);
		expect(alone).toHaveLength(1);
	});
});

describe("board", () => {
	test("places moved since yesterday", () => {
		expect(placesMoved(12, 14)).toBe(2);
		expect(placesMoved(19, 15)).toBe(-4);
		expect(placesMoved(3, null)).toBe(0);
	});

	test("head to head share", () => {
		expect(headToHead(0, 0)).toBe(50);
		expect(headToHead(300, 100)).toBe(75);
	});
});
