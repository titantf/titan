import { describe, expect, test } from "bun:test";

import {
	collectorLevel,
	collectorLevelFromPoints,
	collectorPointsFor,
	collectorProgress,
	collectorStanding,
} from "./collector-levels";

describe("collector levels", () => {
	test("level n needs 5 n (n - 1) / 2 points", () => {
		expect([1, 2, 3, 10].map(collectorPointsFor)).toEqual([0, 5, 15, 225]);
		for (let n = 1; n <= 200; n += 1) {
			expect(collectorLevelFromPoints(collectorPointsFor(n))).toBe(n);
			expect(collectorLevelFromPoints(collectorPointsFor(n + 1) - 1)).toBe(n);
		}
	});

	test("finished sets add their bonus; empty sets never count", () => {
		const sets = [
			{ owned: 2, total: 2 },
			{ owned: 5, total: 3 },
			{ owned: 1, total: 4 },
			{ owned: 0, total: 0 },
		];
		const items = collectorProgress("items", sets);
		// 2 + 3 + 1 unique, two finished sets: 6 + 2 × 25 = 56.
		expect(items).toMatchObject({ complete: false, level: 5, points: 56 });
		expect(collectorProgress("cards", sets).points).toBe(6 + 2 * 20);
	});

	test("collectorLevel: the chip's level, or null with no point at all", () => {
		expect(collectorLevel("items", [])).toBeNull();
		expect(collectorLevel("cards", [{ owned: 0, total: 9 }])).toBeNull();
		expect(collectorLevel("cards", [{ owned: 1, total: 9 }])).toEqual({
			complete: false,
			level: 1,
		});
		expect(collectorLevel("cards", [{ owned: 9, total: 9 }])).toEqual({
			complete: true,
			level: collectorProgress("cards", [{ owned: 9, total: 9 }]).level,
		});
	});

	test("collectorStanding: the level with its counts, null with no point", () => {
		expect(collectorStanding("items", [{ owned: 0, total: 3 }])).toBeNull();
		const sets = [
			{ owned: 2, total: 2 },
			{ owned: 1, total: 4 },
			{ owned: 0, total: 0 },
		];
		// 3 unique, one finished section: 3 + 25 = 28 points, level 3.
		expect(collectorStanding("items", sets)).toEqual({
			complete: false,
			level: 3,
			points: 28,
			sets: 2,
			setsDone: 1,
			unique: 3,
		});
		// One of them is in both sections: the same points, one item less.
		expect(collectorStanding("items", sets, 2)).toMatchObject({
			points: 28,
			unique: 2,
		});
	});
});
