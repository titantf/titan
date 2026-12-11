import { describe, expect, test } from "bun:test";

import { calculateLevel, LEVEL_CURVE, levelProgress } from "./level";

describe("level curve (shared by stats, user cards and the game API)", () => {
	test("calculateLevel follows LEVEL_CURVE", () => {
		expect(calculateLevel(0)).toBe(1);
		expect(calculateLevel(LEVEL_CURVE.linearUntil)).toBe(25);
		expect(
			calculateLevel(LEVEL_CURVE.linearUntil + LEVEL_CURVE.perLevelAfter)
		).toBe(26);
	});

	test("levelProgress: level 1 spans 0-1 999, then 1 000 / 20 000 per level", () => {
		expect(levelProgress(0)).toEqual({ level: 1, progress: 0 });
		expect(levelProgress(1000)).toEqual({ level: 1, progress: 0.5 });
		expect(levelProgress(2500)).toEqual({ level: 2, progress: 0.5 });
		expect(levelProgress(25_000)).toEqual({ level: 25, progress: 0 });
		expect(levelProgress(35_000)).toEqual({ level: 25, progress: 0.5 });
		expect(levelProgress(45_000)).toEqual({ level: 26, progress: 0 });
	});
});
