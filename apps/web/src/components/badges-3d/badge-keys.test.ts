/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import {
	BADGE_MODEL_BASE,
	badgeModelName,
	badgeModelUrl,
	badgeNumberSize,
	careerBadgeKey,
	collectorBadgeKey,
	legacyBadgeKey,
	levelBadgeKey,
	rebirthBadgeKey,
	seasonBadgeKey,
	seasonEndBadgeKey,
	seasonRankBadgeKey,
	seasonRankMetal,
} from "@/components/badges-3d/badge-keys";
import { KIT_MEDALS, yearsKey } from "@/components/badges-3d/medal-kit";

const PRESTIGE_KEY = /^prestige:\d:\d$/;
const MODELS = join(import.meta.dir, "../../../public", BADGE_MODEL_BASE);

interface IndexEntry {
	badge: string;
	bytes: number;
	file: string;
}

const index: IndexEntry[] = JSON.parse(
	readFileSync(join(MODELS, "index.json"), "utf8")
);

describe("badge models", () => {
	test("every model's key maps back to its own file", () => {
		expect(index.length).toBe(179);
		for (const { badge, file, bytes } of index) {
			expect(`${badgeModelName(badge)}.glb`).toBe(file);
			expect(statSync(join(MODELS, file)).size).toBe(bytes);
		}
	});

	test("keys that name no model map to nothing", () => {
		for (const key of [
			"career:6:1",
			"career:0:9",
			"prestige:5:1",
			"season:gold:2",
			"collector:items:6:0",
			"rebirth:6",
			"season-end:top5",
			"season-rank:platinum",
			"legacy:4",
			"contributor:6",
			"years:2",
			"contracts:x",
			"nope",
		]) {
			expect(badgeModelName(key)).toBeNull();
			expect(badgeModelUrl(key)).toBeNull();
		}
	});
});

describe("key builders", () => {
	test("every key a builder makes has a model", () => {
		const keys = new Set(index.map((e) => e.badge));
		const built = [
			...Array.from({ length: 1200 }, (_, i) => careerBadgeKey(i + 1)),
			...Array.from({ length: 400 }, (_, i) => seasonBadgeKey(i + 1)),
			...Array.from({ length: 40 }, (_, i) =>
				collectorBadgeKey("items", i + 1, i % 2 === 0)
			),
			...Array.from({ length: 40 }, (_, i) => collectorBadgeKey("cards", i)),
			...Array.from({ length: 120 }, (_, i) =>
				seasonRankBadgeKey(i + 1, i > 60)
			),
			levelBadgeKey("pass", 12),
			levelBadgeKey("pass", 12, { showNumber: false }),
			legacyBadgeKey(1),
			legacyBadgeKey(2),
			legacyBadgeKey(3),
			...KIT_MEDALS.map((m) => m.key),
			...Array.from({ length: 30 }, (_, i) => yearsKey(i + 1)),
		];
		for (const key of built) {
			expect(keys.has(key)).toBe(true);
		}
	});

	test("career levels climb grades, then prestige", () => {
		expect(careerBadgeKey(1)).toBe("career:0:1");
		expect(careerBadgeKey(1)).toBe(levelBadgeKey("career", 1));
		expect(careerBadgeKey(100_000)).toMatch(PRESTIGE_KEY);
	});

	test("rebirths: only the earned milestones", () => {
		expect(rebirthBadgeKey(10)).toBe("rebirth:10");
		expect(rebirthBadgeKey(7)).toBeNull();
		expect(badgeModelUrl(rebirthBadgeKey(50))).toBe(
			`${BADGE_MODEL_BASE}/rebirth-50.glb`
		);
	});

	test("season-end medals and rank metals", () => {
		expect(seasonEndBadgeKey("top10", true)).toBe("season-end:top10:xmas");
		expect(seasonEndBadgeKey("top7")).toBeNull();
		expect([1, 2, 4, 11, 26, 51].map(seasonRankMetal)).toEqual([
			"australium",
			"gold",
			"silver",
			"bronze",
			"steel",
			"tin",
		]);
	});

	test("years: a model per step, the count drawn on it", () => {
		expect([1, 2, 3, 6, 7, 9, 10, 40].map(yearsKey)).toEqual([
			"years:1",
			"years:1",
			"years:3",
			"years:5",
			"years:7",
			"years:7",
			"years:10",
			"years:10",
		]);
	});

	test("number sizes follow the 2D badge", () => {
		expect(
			["7", "42", "812", "1,204", "11.7K", "123,456"].map(badgeNumberSize)
		).toEqual([17, 17, 14, 11.5, 11.5, 9.5]);
	});
});
