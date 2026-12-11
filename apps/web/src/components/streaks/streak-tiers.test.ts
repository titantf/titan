import { describe, expect, test } from "bun:test";

import { FLAME_BOX } from "./flame-renderer";
import type { StreakIntensity } from "./streak-tiers";
import {
	STREAK_TIERS,
	streakFlame,
	streakIntensity,
	streakTier,
} from "./streak-tiers";

describe("streakTier", () => {
	test("no streak has no tier", () => {
		expect(streakTier(0)).toBeNull();
		expect(streakTier(-3)).toBeNull();
		expect(streakTier(Number.NaN)).toBeNull();
	});

	test("the vephius ranges", () => {
		const cases: [number, string][] = [
			[1, "none"],
			[2, "blue"],
			[7, "blue"],
			[8, "green"],
			[14, "green"],
			[15, "yellow"],
			[30, "yellow"],
			[31, "orange"],
			[60, "orange"],
			[61, "red"],
			[120, "red"],
			[121, "pink"],
			[360, "pink"],
			[361, "purple"],
			[720, "purple"],
			[721, "white"],
			[5000, "white"],
		];
		for (const [days, id] of cases) {
			expect(streakTier(days)?.id).toBe(id);
		}
	});

	test("tiers follow on with no gaps", () => {
		for (let i = 1; i < STREAK_TIERS.length; i += 1) {
			expect(STREAK_TIERS[i]?.from).toBe((STREAK_TIERS[i - 1]?.to ?? 0) + 1);
		}
	});

	test("every sample day falls in its own tier", () => {
		for (const tier of STREAK_TIERS) {
			for (const day of tier.samples) {
				expect(streakTier(day)?.id).toBe(tier.id);
			}
		}
	});
});

describe("streakIntensity", () => {
	test("the vephius heights", () => {
		const cases: [number, StreakIntensity][] = [
			[1, "none"],
			[3, "low"],
			[5, "medium"],
			[6, "high"],
			[9, "low"],
			[11, "medium"],
			[12, "high"],
			[19, "low"],
			[24, "medium"],
			[25, "high"],
			[39, "low"],
			[50, "high"],
			[79, "low"],
			[100, "high"],
			[179, "low"],
			[270, "high"],
			[479, "low"],
			[600, "high"],
			[799, "low"],
			[899, "medium"],
			[1000, "high"],
			[1001, "max"],
		];
		for (const [days, intensity] of cases) {
			expect(streakIntensity(days)).toBe(intensity);
		}
	});

	test("no flame without a streak fire", () => {
		expect(streakFlame("none")).toBeNull();
	});

	test("more fire as it grows", () => {
		const order: StreakIntensity[] = ["low", "medium", "high", "max"];
		const looks = order.map((intensity) => streakFlame(intensity));
		for (let i = 1; i < looks.length; i += 1) {
			const before = looks[i - 1];
			const after = looks[i];
			expect(after?.height).toBeGreaterThan(before?.height ?? 0);
			expect(after?.speed).toBeGreaterThan(before?.speed ?? 0);
			expect(after?.sparks).toBeGreaterThan(before?.sparks ?? -1);
			expect(after?.power).toBeGreaterThanOrEqual(before?.power ?? 0);
		}
	});

	test("the tallest flame stays inside its canvas", () => {
		// The shader puts the tip at 1 + height * 1.25 avatar radii above the
		// centre; the canvas reaches (0.5 + FLAME_BOX.above) * 2 radii.
		const tip = 1 + (streakFlame("max")?.height ?? 0) * 1.25;
		expect(tip).toBeLessThan((0.5 + FLAME_BOX.above) * 2);
	});
});
