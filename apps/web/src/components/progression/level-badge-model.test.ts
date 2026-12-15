import { describe, expect, test } from "bun:test";

import {
	careerLabel,
	careerRank,
	careerRankName,
	collectorLabel,
	collectorLevelFromPoints,
	collectorPointsFor,
	collectorProgress,
	seasonLabel,
	seasonRank,
} from "./level-badge-model";

const name = (level: number) => careerRankName(careerRank(level));

describe("career badges follow the game's level-up tiers", () => {
	test("tier I: a grade every 25 levels", () => {
		expect(name(1)).toBe("Civilian I");
		expect(name(25)).toBe("Civilian I");
		expect(name(26)).toBe("Freelance I");
		expect(name(51)).toBe("Mercenary I");
		expect(name(76)).toBe("Commando I");
		expect(name(101)).toBe("Assassin I");
		expect(name(126)).toBe("Elite I");
		expect(name(150)).toBe("Elite I");
	});

	test("tiers II to VIII: 150 levels each from 151", () => {
		expect(name(151)).toBe("Civilian II");
		expect(name(176)).toBe("Freelance II");
		expect(name(300)).toBe("Elite II");
		expect(name(301)).toBe("Civilian III");
		expect(name(1051)).toBe("Civilian VIII");
		expect(name(1176)).toBe("Elite VIII");
		expect(name(1200)).toBe("Elite VIII");
	});

	test("prestige: a step every 100 levels from 1201", () => {
		expect(name(1201)).toBe("Bronze ★");
		expect(name(1301)).toBe("Bronze ★★");
		expect(name(1701)).toBe("Silver ★");
		expect(name(3501)).toBe("Diamond ★★★★");
		expect(name(3601)).toBe("Diamond ★★★★★");
		expect(name(99_999)).toBe("Diamond ★★★★★");
		expect(careerRank(3601)).toMatchObject({ top: true });
		expect(careerRank(3600)).toMatchObject({ top: false });
	});

	test("odd input still draws a badge", () => {
		expect(name(0)).toBe("Civilian I");
		expect(name(-5)).toBe("Civilian I");
		expect(name(Number.NaN)).toBe("Civilian I");
		expect(careerLabel(812)).toBe("Level 812, Mercenary VI");
		expect(careerLabel(11_756).startsWith("Level 11,756, ")).toBe(true);
	});
});

describe("season badges", () => {
	test("the rim changes at the season milestones", () => {
		expect(seasonRank(4).rim).toBe("plain");
		expect(seasonRank(5).rim).toBe("bronze");
		expect(seasonRank(15).rim).toBe("silver");
		expect(seasonRank(30).rim).toBe("gold");
		expect(seasonRank(50).rim).toBe("spectrum");
	});

	test("season prestige: a star per 50 levels past 50, five at most", () => {
		expect(seasonRank(99).stars).toBe(0);
		expect(seasonRank(100).stars).toBe(1);
		expect(seasonRank(150).stars).toBe(2);
		expect(seasonRank(300).stars).toBe(5);
		expect(seasonRank(5000).stars).toBe(5);
		expect(seasonLabel(37)).toBe("Season level 37, Gold rim");
		expect(seasonLabel(160)).toBe(
			"Season level 160, Spectrum rim, ★★ season prestige"
		);
	});
});

describe("collector levels", () => {
	test("the curve: 0, 5, 15, 30 points for levels 1 to 4, 225 for 10", () => {
		expect(collectorLevelFromPoints(0)).toBe(1);
		expect(collectorLevelFromPoints(4)).toBe(1);
		expect(collectorLevelFromPoints(5)).toBe(2);
		expect(collectorLevelFromPoints(15)).toBe(3);
		expect(collectorLevelFromPoints(29)).toBe(3);
		expect(collectorLevelFromPoints(30)).toBe(4);
		expect(collectorLevelFromPoints(225)).toBe(10);
		expect(collectorLevelFromPoints(224)).toBe(9);
		for (let n = 1; n < 200; n += 1) {
			expect(collectorLevelFromPoints(collectorPointsFor(n))).toBe(n);
		}
	});

	test("points: one per unique, a bonus per finished set", () => {
		const p = collectorProgress("items", [
			{ owned: 10, total: 10 },
			{ owned: 3, total: 8 },
			{ owned: 0, total: 0 },
		]);
		expect(p.unique).toBe(13);
		expect(p.setsDone).toBe(1);
		expect(p.points).toBe(13 + 25);
		expect(p.level).toBe(collectorLevelFromPoints(38));
		expect(p.complete).toBe(false);
		expect(p.into + collectorPointsFor(p.level)).toBe(p.points);
	});

	test("cards: duplicates don't count twice, all series done is complete", () => {
		const p = collectorProgress("cards", [
			{ owned: 12, total: 9 },
			{ owned: 6, total: 6 },
		]);
		expect(p.unique).toBe(15);
		expect(p.points).toBe(15 + 2 * 20);
		expect(p.complete).toBe(true);
		expect(collectorProgress("cards", []).complete).toBe(false);
	});

	test("ranks every five levels", () => {
		expect(collectorLabel("items", 1)).toBe("Item collector level 1, Rookie");
		expect(collectorLabel("cards", 5)).toBe("Card collector level 5, Picker");
		expect(collectorLabel("items", 24)).toBe(
			"Item collector level 24, Curator"
		);
		expect(collectorLabel("items", 90)).toBe(
			"Item collector level 90, Archivist"
		);
	});
});
