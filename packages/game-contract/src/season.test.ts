import { describe, expect, test } from "bun:test";

import {
	levelFromXp,
	progressInLevel,
	SEASON_LEVEL_MILESTONES,
	xpForLevel,
	xpToNextLevel,
} from "./season";

describe("season level curve", () => {
	test("level n needs 1000 + 250 (n - 1) XP to reach n + 1", () => {
		expect(xpToNextLevel(1)).toBe(1000);
		expect(xpToNextLevel(2)).toBe(1250);
		expect(xpToNextLevel(3)).toBe(1500);
		expect(xpToNextLevel(100)).toBe(1000 + 250 * 99);
		for (let n = 1; n < 300; n += 1) {
			expect(xpForLevel(n + 1) - xpForLevel(n)).toBe(1000 + 250 * (n - 1));
		}
	});

	test("xpForLevel is the running total", () => {
		expect(xpForLevel(1)).toBe(0);
		expect(xpForLevel(2)).toBe(1000);
		expect(xpForLevel(3)).toBe(2250);
		expect(xpForLevel(4)).toBe(3750);
		expect(xpForLevel(10)).toBe(18_000);
		// Below level 1 is level 1.
		expect(xpForLevel(0)).toBe(0);
	});

	test("levelFromXp at and around every boundary, no cap", () => {
		expect(levelFromXp(0)).toBe(1);
		expect(levelFromXp(999)).toBe(1);
		expect(levelFromXp(1000)).toBe(2);
		expect(levelFromXp(2249)).toBe(2);
		expect(levelFromXp(2250)).toBe(3);
		for (let n = 1; n <= 2000; n += 1) {
			const at = xpForLevel(n);
			expect(levelFromXp(at)).toBe(n);
			if (at > 0) {
				expect(levelFromXp(at - 1)).toBe(n - 1);
			}
		}
		// Far past any milestone: still exact.
		expect(levelFromXp(xpForLevel(50_000))).toBe(50_000);
		expect(levelFromXp(xpForLevel(50_000) - 1)).toBe(49_999);
	});

	test("bad input counts as 0 XP", () => {
		expect(levelFromXp(-5)).toBe(1);
		expect(levelFromXp(Number.NaN)).toBe(1);
		expect(levelFromXp(1999.9)).toBe(2);
	});

	test("progressInLevel splits the total", () => {
		expect(progressInLevel(0)).toEqual({
			level: 1,
			progress: 0,
			xpForNextLevel: 1000,
			xpIntoLevel: 0,
		});
		expect(progressInLevel(1625)).toEqual({
			level: 2,
			progress: 0.5,
			xpForNextLevel: 1250,
			xpIntoLevel: 625,
		});
		const p = progressInLevel(xpForLevel(25) + 10);
		expect(p.level).toBe(25);
		expect(p.xpIntoLevel).toBe(10);
		expect(p.xpForNextLevel).toBe(1000 + 250 * 24);
	});

	test("monthly milestones are levels 5, 15, 30 and 50", () => {
		expect(SEASON_LEVEL_MILESTONES).toEqual([5, 15, 30, 50]);
		// Season XP each milestone needs (quoted in the docs page).
		expect(SEASON_LEVEL_MILESTONES.map((m) => xpForLevel(m))).toEqual([
			5500, 36_750, 130_500, 343_000,
		]);
	});
});
