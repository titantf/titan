import { describe, expect, test } from "bun:test";
import {
	ACHIEVEMENTS,
	achievementState,
	bestCoins,
	COIN_TOTAL,
	coinCount,
	shortGoal,
	taskText,
} from "./catalog";
import { daysUntil, serviceMetal, serviceOf, serviceTitle } from "./service";

const find = (id: string) => {
	const achievement = ACHIEVEMENTS.find((a) => a.id === id);
	if (!achievement) {
		throw new Error(`no achievement ${id}`);
	}
	return achievement;
};

describe("achievement catalogue", () => {
	test("ids are unique and every ladder climbs", () => {
		expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(
			ACHIEVEMENTS.length
		);
		for (const a of ACHIEVEMENTS) {
			expect(a.goals[0]).toBeGreaterThan(0);
			expect(a.goals[1]).toBeGreaterThan(a.goals[0]);
			expect(a.goals[2]).toBeGreaterThan(a.goals[1]);
			expect(a.goals[3]).toBeGreaterThan(a.goals[2]);
		}
		expect(COIN_TOTAL).toBe(ACHIEVEMENTS.length * 4);
	});

	test("a goal of one has its own wording", () => {
		for (const a of ACHIEVEMENTS) {
			if (a.goals[0] === 1) {
				expect(a.once).toBeTruthy();
			}
		}
		expect(taskText(find("town-crier"), 1)).toBe("Write your first post");
		expect(taskText(find("town-crier"), 25)).toBe("Write 25 posts");
		expect(taskText(find("body-count"), 1000)).toBe("Get 1,000 kills");
	});
});

describe("achievementState", () => {
	const kills = find("body-count"); // 100, 1,000, 10,000, 100,000

	test("a coin is struck exactly at its goal", () => {
		expect(achievementState(kills, 99)).toMatchObject({ next: 100, tier: -1 });
		expect(achievementState(kills, 100)).toMatchObject({ next: 1000, tier: 0 });
		expect(achievementState(kills, 99_999)).toMatchObject({
			next: 100_000,
			tier: 2,
		});
		expect(achievementState(kills, 100_000)).toMatchObject({
			next: null,
			tier: 3,
		});
	});

	test("bad numbers count as nothing", () => {
		expect(achievementState(kills, Number.NaN).tier).toBe(-1);
		expect(achievementState(kills, -5).value).toBe(0);
		expect(achievementState(kills, 100.9).value).toBe(100);
	});

	test("coins add up across metals and the best come first", () => {
		const states = [
			achievementState(kills, 1500), // Silver: 2 coins
			achievementState(find("overtime"), 2000), // Australium: 4 coins
			achievementState(find("contractor"), 0), // none
		];
		expect(coinCount(states)).toBe(6);
		expect(bestCoins(states, 4).map((s) => s.achievement.id)).toEqual([
			"overtime",
			"body-count",
		]);
	});

	test("goals shorten for the ladder with the site-wide rule", () => {
		expect([750, 2500, 100_000, 2_500_000].map(shortGoal)).toEqual([
			"750",
			"2,500",
			"100K",
			"2.5M",
		]);
	});
});

describe("years of service", () => {
	const now = new Date("2026-11-29T12:00:00Z");
	const service = (at: string | null) =>
		serviceOf({ at, generation: at ? 2 : 1 }, now);

	test("no enlistment date is First Generation", () => {
		expect(service(null)).toEqual({ kind: "first-gen" });
		expect(serviceTitle(service(null))).toBe("First Generation");
	});

	test("under a year is a recruit, with the first patch ahead", () => {
		const s = service("2026-03-01T00:00:00Z");
		expect(s.kind).toBe("recruit");
		expect(s.kind === "recruit" && s.nextAt.toISOString()).toBe(
			"2027-03-01T00:00:00.000Z"
		);
	});

	test("a year counts on the anniversary, not a day before", () => {
		expect(service("2023-11-29T12:00:00Z")).toMatchObject({
			kind: "years",
			years: 3,
		});
		const short = service("2023-11-30T00:00:00Z");
		expect(short).toMatchObject({ kind: "years", years: 2 });
		expect(short.kind === "years" && daysUntil(short.nextAt, now)).toBe(1);
	});

	test("29 February enlistments move to 1 March off leap years", () => {
		const s = service("2020-02-29T00:00:00Z");
		expect(s).toMatchObject({ kind: "years", years: 6 });
		expect(s.kind === "years" && s.nextAt.toISOString().slice(0, 10)).toBe(
			"2027-03-01"
		);
	});

	test("a future or broken date is a recruit, never negative years", () => {
		expect(service("2027-01-01T00:00:00Z").kind).toBe("recruit");
		expect(service("nonsense").kind).toBe("recruit");
	});

	test("the rim metal gets better with age", () => {
		expect([1, 2, 3, 4, 5, 9, 10, 14].map(serviceMetal)).toEqual([
			"bronze",
			"bronze",
			"silver",
			"silver",
			"gold",
			"gold",
			"australium",
			"australium",
		]);
		expect(serviceTitle(service("2025-06-01T00:00:00Z"))).toBe(
			"1 year of service"
		);
	});
});
