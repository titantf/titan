/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { searchLevels } from "./battlepass-search";
import type { BattlepassLevel, RewardItem } from "./types";

const item = (key: string, quality: string, name: string): RewardItem => ({
	description: "",
	id: key,
	image: "",
	key,
	name,
	quality,
});

const levels: BattlepassLevel[] = [
	{
		items: [
			item("a", "Unique", "Rocket Launcher"),
			item("b", "Strange", "Scattergun"),
		],
		level: 1,
	},
	{ items: [item("c", "Strange", "Rocket Launcher")], level: 10 },
	{ items: [], level: 11 },
];

const keys = (rows: BattlepassLevel[]) =>
	rows.map((l) => [l.level, l.items.map((i) => i.key)]);

describe("searchLevels", () => {
	test("keeps every level without words", () => {
		expect(searchLevels(levels, "  ")).toBe(levels);
	});

	test("keeps only the matching rewards and their levels", () => {
		expect(keys(searchLevels(levels, "rocket"))).toEqual([
			[1, ["a"]],
			[10, ["c"]],
		]);
	});

	test("reads quality and name together, any order", () => {
		expect(keys(searchLevels(levels, "launcher STRANGE"))).toEqual([
			[10, ["c"]],
		]);
	});

	test("a level number keeps the whole level", () => {
		expect(keys(searchLevels(levels, "level 10"))).toEqual([[10, ["c"]]]);
	});

	test("a tier number keeps the whole tier", () => {
		expect(keys(searchLevels(levels, "tier 10"))).toEqual([[10, ["c"]]]);
	});

	test("nothing matches", () => {
		expect(searchLevels(levels, "minigun")).toEqual([]);
	});
});
