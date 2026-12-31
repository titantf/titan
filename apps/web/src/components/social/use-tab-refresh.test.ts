import { expect, test } from "bun:test";

import { keysOf } from "./use-tab-refresh";

const PLAYER = "76561198700000001";

test("the Collection tab reloads the MvM Book with the other books", async () => {
	expect(await keysOf(PLAYER, "collection")).toContainEqual([
		"stats",
		"mission-list",
		PLAYER,
	]);
	expect(await keysOf(PLAYER, "inventory")).not.toContainEqual([
		"stats",
		"mission-list",
		PLAYER,
	]);
});

test("a tab with one list reloads that list, a drawn one nothing", async () => {
	expect(await keysOf(PLAYER, "runs")).toEqual([
		["social", "profile-runs", PLAYER],
	]);
	expect(await keysOf(PLAYER, "statistics")).toEqual([]);
});
