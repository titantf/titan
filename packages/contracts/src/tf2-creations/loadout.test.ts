import { describe, expect, test } from "bun:test";

import { creationNameSchema } from "./common";
import type { Loadout } from "./loadout";
import { loadoutContract } from "./loadout";
import { findLoadoutItemProblems } from "./loadout-item";

/** Stock Scout weapons: a loadout every rule here accepts. */
const STOCK_SCOUT_PAYLOAD: Loadout["Payload"] = {
	class: "scout",
	held: "primary",
	items: [
		{ defindex: 13, slot: "primary" },
		{ defindex: 23, slot: "secondary" },
		{ defindex: 0, slot: "melee" },
	],
	schemaVersion: 1,
};

describe("findLoadoutItemProblems", () => {
	test("a stock loadout has no problems", () => {
		expect(findLoadoutItemProblems(STOCK_SCOUT_PAYLOAD.items)).toEqual([]);
	});

	test("one item per weapon slot, three cosmetics, each item once", () => {
		expect(
			findLoadoutItemProblems([
				{ defindex: 13, slot: "primary" },
				{ defindex: 45, slot: "primary" },
				{ defindex: 1, slot: "cosmetic" },
				{ defindex: 2, slot: "cosmetic" },
				{ defindex: 3, slot: "cosmetic" },
				{ defindex: 4, slot: "cosmetic" },
				{ defindex: 4, slot: "cosmetic" },
			]).map((problem) => problem.index)
		).toEqual([1, 5, 6, 6]);
	});

	test("Australium and Festive only on weapons", () => {
		expect(
			findLoadoutItemProblems([
				{ australium: true, defindex: 13, slot: "primary" },
				{ defindex: 1, festive: true, slot: "cosmetic" },
				{ australium: true, defindex: 25, slot: "pda" },
			])
		).toEqual([
			{ index: 1, message: "Only weapons can be Australium or Festive" },
			{ index: 2, message: "Only weapons can be Australium or Festive" },
		]);
	});
});

describe("loadout contract", () => {
	test("create input defaults to private and refuses unknown fields", () => {
		const input = loadoutContract.createInput.parse({
			name: "  Stock Scout  ",
			payload: STOCK_SCOUT_PAYLOAD,
		});
		expect(input.visibility).toBe("private");
		expect(input.name).toBe("Stock Scout");
		expect(
			loadoutContract.createInput.safeParse({
				name: "x",
				ownerId: "a".repeat(24),
				payload: STOCK_SCOUT_PAYLOAD,
			}).success
		).toBe(false);
	});

	test("an update must change something", () => {
		expect(loadoutContract.updateInput.safeParse({}).success).toBe(false);
		expect(
			loadoutContract.updateInput.safeParse({ visibility: "public" }).success
		).toBe(true);
	});

	test("browse filters default the sort and refuse an unknown class", () => {
		expect(loadoutContract.browseFilters.parse({ class: "spy" })).toEqual({
			class: "spy",
			sort: "new",
		});
		expect(
			loadoutContract.browseFilters.safeParse({ class: "civilian" }).success
		).toBe(false);
		expect(
			loadoutContract.browseFilters.safeParse({ sort: "oldest" }).success
		).toBe(false);
	});

	test("list rows carry only the preview fields", () => {
		expect(loadoutContract.previewKeys.toSorted()).toEqual(
			Object.keys(STOCK_SCOUT_PAYLOAD).toSorted()
		);
	});
});

describe("names", () => {
	test("one line of plain text, 1 to 80 characters", () => {
		const accepts = (name: string) =>
			creationNameSchema.safeParse(name).success;
		expect(accepts("Tab\there")).toBe(false);
		expect(accepts("two\nlines")).toBe(false);
		expect(accepts("C1\u0085")).toBe(false);
		expect(accepts("Bold <b>hat</b>")).toBe(false);
		expect(accepts("Über Scout ☆ <3")).toBe(true);
		expect(accepts("a".repeat(81))).toBe(false);
		expect(accepts("   ")).toBe(false);
	});
});
