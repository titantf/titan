/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	GUILD_CONTRACT_TAKES_MAX,
	GUILD_RUN_POINTS,
	GUILD_WEEK_PICKS_MAX,
	pickedGoal,
	runPoints,
} from "./guild-picks-rules";
import { capFor, contractProgress, medalFor } from "./guilds-rules";

describe("picked weekly contracts", () => {
	test("goal is one finished run per sized member, kept in 5 to 15", () => {
		expect(pickedGoal(1)).toBe(GUILD_RUN_POINTS * 5);
		expect(pickedGoal(9)).toBe(GUILD_RUN_POINTS * 9);
		expect(pickedGoal(40)).toBe(GUILD_RUN_POINTS * 15);
	});

	test("run points: done is full, part-done is the share rounded down", () => {
		expect(runPoints(0.3, true)).toBe(GUILD_RUN_POINTS);
		expect(runPoints(0.999, false)).toBe(99);
		expect(runPoints(0.5, false)).toBe(50);
		expect(runPoints(-1, false)).toBe(0);
		expect(runPoints(4, false)).toBe(GUILD_RUN_POINTS);
	});

	test("one member cannot fill the bar alone", () => {
		const goal = pickedGoal(10);
		expect(contractProgress([GUILD_RUN_POINTS * 50], goal)).toBe(capFor(goal));
		expect(medalFor(capFor(goal), goal)).toBeNull();
	});

	test("the takes of a week are just enough for the cap of the largest guild", () => {
		const cap = capFor(pickedGoal(1000));
		expect(GUILD_CONTRACT_TAKES_MAX * GUILD_RUN_POINTS).toBe(cap);
	});

	test("three picks a week", () => {
		expect(GUILD_WEEK_PICKS_MAX).toBe(3);
	});
});
