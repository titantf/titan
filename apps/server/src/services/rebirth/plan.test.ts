// The rebirth numbers of issue #675, checked against its table.
import { describe, expect, test } from "bun:test";

import { rebirthBadgesEarned } from "@hype/contracts/rebirth-plan";

import { xpForLevel } from "../core/level";
import { nextRebirth, planRebirth, rebirthBadges } from "./plan";

describe("planRebirth", () => {
	test("level 149 cannot, level 150 can and starts over at level 1", () => {
		expect(planRebirth(0, xpForLevel(150) - 1)).toBeNull();
		expect(planRebirth(0, xpForLevel(150))).toEqual({
			boost: 1.5,
			chests: 1,
			levelAfter: 1,
			spentXp: 2_525_000,
			to: 1,
		});
	});

	test("level 1200 pays for four: R4 at level 245 with 3x", () => {
		const xp = xpForLevel(1200);
		expect(xp).toBe(23_525_000);
		expect(planRebirth(0, xp)).toEqual({
			boost: 3,
			chests: 4,
			levelAfter: 245,
			spentXp: 19_100_000,
			to: 4,
		});
	});

	test("a number stops it there, and never adds one the XP does not pay for", () => {
		const xp = xpForLevel(1200);
		expect(planRebirth(0, xp, 1)).toEqual({
			boost: 1.5,
			chests: 1,
			levelAfter: 1073,
			spentXp: 2_525_000,
			to: 1,
		});
		expect(planRebirth(0, xp, 3)).toEqual({
			boost: 2.5,
			chests: 3,
			levelAfter: 596,
			spentXp: 12_075_000,
			to: 3,
		});
		expect(planRebirth(0, xp, 4)).toEqual(planRebirth(0, xp));
		expect(planRebirth(0, xp, 500)).toEqual(planRebirth(0, xp));
		expect(planRebirth(0, xpForLevel(150) - 1, 1)).toBeNull();
	});

	test("the badges on the way", () => {
		expect(rebirthBadgesEarned(0, 1)).toEqual([1]);
		expect(rebirthBadgesEarned(0, 4)).toEqual([1, 2, 3, 4]);
		expect(rebirthBadgesEarned(4, 12)).toEqual([5, 10]);
		expect(rebirthBadgesEarned(5, 9)).toEqual([]);
	});

	test("each rebirth asks for its own level, from the fifth on always 450", () => {
		expect(planRebirth(1, xpForLevel(225) - 1)).toBeNull();
		expect(planRebirth(1, xpForLevel(225))?.to).toBe(2);
		expect(planRebirth(2, xpForLevel(300))?.boost).toBe(2.5);
		expect(planRebirth(3, xpForLevel(375))?.boost).toBe(3);
		expect(planRebirth(4, xpForLevel(450) - 1)).toBeNull();
		expect(planRebirth(9, xpForLevel(450) * 2 + 5)).toEqual({
			boost: 3,
			chests: 2,
			levelAfter: 1,
			spentXp: xpForLevel(450) * 2,
			to: 11,
		});
	});

	test("the XP of the table", () => {
		expect([0, 1, 2, 3, 4, 5].map((n) => nextRebirth(n).xp)).toEqual([
			2_525_000, 4_025_000, 5_525_000, 7_025_000, 8_525_000, 8_525_000,
		]);
	});
});

test("badges take the time of the confirm that passed their number", () => {
	const first = new Date("2026-12-01T00:00:00.000Z");
	const second = new Date("2026-12-02T00:00:00.000Z");
	const badges = rebirthBadges([
		{ at: second, from: 4, to: 6 },
		{ at: first, from: 0, to: 4 },
	]);
	expect(badges.map((b) => b.rebirths)).toEqual([1, 2, 3, 4, 5, 10, 25, 50]);
	expect(badges.map((b) => b.earnedAt)).toEqual([
		...new Array(4).fill(first.toISOString()),
		second.toISOString(),
		null,
		null,
		null,
	]);
});
