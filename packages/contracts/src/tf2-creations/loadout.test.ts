import { describe, expect, test } from "bun:test";

import { creationNameSchema } from "./common";
import { type Loadout, loadoutContract } from "./loadout";
import {
	findLoadoutItemProblems,
	type LoadoutItem,
	loadoutItemSchema,
} from "./loadout-item";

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

	test("one taunt beside the three cosmetics", () => {
		const items: Loadout["Payload"]["items"] = [
			...STOCK_SCOUT_PAYLOAD.items,
			{ defindex: 1, slot: "cosmetic" },
			{ defindex: 2, slot: "cosmetic" },
			{ defindex: 3, slot: "cosmetic", unusual: 13 },
			{ defindex: 1118, slot: "taunt", unusual: 3001 },
		];
		expect(
			loadoutContract.createInput.safeParse({
				name: "Full",
				payload: { ...STOCK_SCOUT_PAYLOAD, items },
			}).success
		).toBe(true);
		expect(
			findLoadoutItemProblems([...items, { defindex: 1119, slot: "taunt" }])
		).toEqual([{ index: 7, message: "The taunt slot is taken" }]);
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

describe("killstreaks on a loadout", () => {
	const problems = (item: Partial<LoadoutItem>) =>
		findLoadoutItemProblems([{ defindex: 18, slot: "primary", ...item }]).map(
			({ message }) => message
		);

	test("a weapon and a sapper can have one, with a sheen", () => {
		expect(problems({ killstreak: 1 })).toEqual([]);
		expect(problems({ killstreak: 3, sheen: 7 })).toEqual([]);
		expect(problems({ killstreak: 2, sheen: 1, slot: "building" })).toEqual([]);
	});

	test("a cosmetic can't, and a sheen needs a Specialized one", () => {
		expect(problems({ killstreak: 3, slot: "cosmetic" })).toEqual([
			"Only weapons can have a killstreak",
		]);
		const needs = ["A sheen needs a Specialized or Professional Killstreak"];
		expect(problems({ killstreak: 1, sheen: 2 })).toEqual(needs);
		expect(problems({ sheen: 2 })).toEqual(needs);
	});

	test("only the sheens TF2 has are read", () => {
		const reads = (sheen: number) =>
			loadoutItemSchema.safeParse({
				defindex: 18,
				killstreak: 3,
				sheen,
				slot: "primary",
			}).success;
		expect([0, 1, 7, 8].map(reads)).toEqual([false, true, true, false]);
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

	test("a weapon keeps its skin, wear and effect", () => {
		const payload: Loadout["Payload"] = {
			...STOCK_SCOUT_PAYLOAD,
			items: [
				{ defindex: 13, skin: 3, slot: "primary", unusual: 701, wear: 2 },
			],
		};
		expect(
			loadoutContract.createInput.parse({ name: "Owl", payload }).payload
		).toEqual(payload);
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
