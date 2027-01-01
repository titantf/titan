import { describe, expect, test } from "bun:test";

import {
	ACHIEVEMENTS,
	type Achievement,
	type AchievementNumbers,
	achievementState,
	achievementStates,
	hoursPlayed,
	reachesGoal,
	taskText,
} from "./achievements";

const byId = (id: string): Achievement => {
	const found = ACHIEVEMENTS.find((one) => one.id === id);
	if (!found) {
		throw new Error(`no achievement ${id}`);
	}
	return found;
};

describe("achievements", () => {
	test("every id is there once and every goal is higher than the last", () => {
		const ids = ACHIEVEMENTS.map(({ id }) => id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const { goals } of ACHIEVEMENTS) {
			expect([...goals].sort((a, b) => a - b)).toEqual([...goals]);
			expect(new Set(goals).size).toBe(goals.length);
		}
	});

	test("a goal counts the moment it is reached", () => {
		const kills = byId("body-count");
		expect(achievementState(kills, 99).tier).toBe(-1);
		expect(achievementState(kills, 100).tier).toBe(0);
		expect(achievementState(kills, 100_000).tier).toBe(3);
	});

	test("a kept coin stays, and the next one still needs its goal", () => {
		const contractor = byId("contractor"); // 5, 25, 100, 500
		expect(achievementState(contractor, 3, 1)).toMatchObject({
			next: 100,
			tier: 1,
			value: 3,
		});
		expect(achievementState(contractor, 100, 1).tier).toBe(2);
		expect(achievementState(contractor, 500, 3).next).toBeNull();
	});

	test("Contractor reads its own number and the coin the player keeps", () => {
		const stats = {
			contractsCompleted: 30,
			hoursPlayed: 0,
			kills: 0,
			lifetimeLevel: 0,
			robotAssists: 0,
			robotKills: 0,
			roundsWon: 0,
		};
		const stateOf = (contractorCoin?: AchievementNumbers["contractorCoin"]) =>
			achievementStates({
				activity: {},
				casino: {},
				stats,
				...(contractorCoin ? { contractorCoin } : {}),
			} as AchievementNumbers).find(
				(state) => state.achievement.id === "contractor"
			);
		expect(stateOf({ contracts: 6, tier: -1 })).toMatchObject({
			tier: 0,
			value: 6,
		});
		expect(stateOf({ contracts: 6, tier: 1 })).toMatchObject({
			next: 100,
			tier: 1,
		});
		// An API answer from before the coin had a number of its own.
		expect(stateOf()).toMatchObject({ tier: 1, value: 30 });
	});

	test("reachesGoal is true only when a new goal lies in the step", () => {
		expect(reachesGoal("body-count", 98, 99)).toBe(false);
		expect(reachesGoal("body-count", 99, 100)).toBe(true);
		expect(reachesGoal("body-count", 100, 101)).toBe(false);
		expect(reachesGoal("body-count", 0, 5000)).toBe(true);
		expect(reachesGoal("body-count", 1000, 999)).toBe(false);
		expect(reachesGoal("no-such-achievement", 0, 1_000_000)).toBe(false);
	});

	test("hours played have one decimal", () => {
		expect(hoursPlayed(0)).toBe(0);
		expect(hoursPlayed(3600 * 10)).toBe(10);
		expect(hoursPlayed(5400)).toBe(1.5);
	});

	test("a goal of 1 has its own words", () => {
		expect(taskText(byId("town-crier"), 1)).toBe("Write your first post");
		expect(taskText(byId("town-crier"), 25)).toBe("Write 25 posts");
	});
});
