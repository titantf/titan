/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	nextLevel,
	PASS_REWARD_LIMITS,
	type RewardRow,
	rewardRows,
	rewardsInput,
	rewardsProblem,
	rowProblem,
} from "./pass-rewards-draft";

const chest = { id: "chest", image: "", name: "Chest", quality: "Rare" };
const row = (level: string, patch: Partial<RewardRow> = {}): RewardRow => ({
	item: chest,
	itemId: chest.id,
	key: `row-${level}`,
	level,
	...patch,
});

describe("the rewards of a battle pass (#6591)", () => {
	test("the saved list opens as it is and goes back unchanged", () => {
		const rows = rewardRows({
			items: [
				{
					_id: "a",
					campaignId: "pass",
					id: "a",
					item: chest,
					itemId: "chest",
					level: 3,
				},
			],
			version: "1",
		});
		expect(rows).toEqual([
			{ item: chest, itemId: "chest", key: "a", level: "3" },
		]);
		expect(rewardsProblem(rows, true)).toBeNull();
		expect(rewardsInput(rows)).toEqual([{ itemId: "chest", level: 3 }]);
	});

	test("a new reward goes one level above the highest", () => {
		expect(nextLevel([])).toBe(1);
		expect(nextLevel([row("7"), row("2"), row("")])).toBe(8);
		expect(nextLevel([row(String(PASS_REWARD_LIMITS.level))])).toBe(
			PASS_REWARD_LIMITS.level
		);
	});

	test("only levels a player can reach are taken", () => {
		for (const level of ["", "0", "-1", "1.5", "1001", "ten"]) {
			expect(rowProblem(row(level))).toContain("from 1 to 1000");
		}
		expect(rowProblem(row("1"))).toBeNull();
		expect(rowProblem(row(" 1000 "))).toBeNull();
		expect(rewardsProblem([row("0"), row("1")], false)).toBe(
			"One reward is not right yet."
		);
		expect(rewardsProblem([row("0"), row("")], false)).toBe(
			"2 rewards are not right yet."
		);
	});

	test("an item that is gone has to be removed", () => {
		expect(rowProblem(row("1", { item: null }))).toContain("Remove it");
	});

	test("only a pass that is off can be emptied", () => {
		expect(rewardsProblem([], true)).toContain("Switch it off");
		expect(rewardsProblem([], false)).toBeNull();
	});
});
