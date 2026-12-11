import { describe, expect, test } from "bun:test";

import { recipeText, sheetRows, stackCopies } from "./group";
import { ITEMS } from "./sample-blueprints";
import { bp, copies, own } from "./test-kit";

describe("copies as stacks", () => {
	test("copies of one item are one stack, untradable copies apart", () => {
		const donuts = copies(ITEMS.donuts, 2);
		const beer = own(ITEMS.beerMug);
		const bound = own(ITEMS.donuts, { tradable: false });
		const stacks = stackCopies([...donuts, beer, bound]);
		expect(stacks.map((s) => [s.key, s.items.length])).toEqual([
			["u1:true", 2],
			["u2:true", 1],
			["u1:false", 1],
		]);
	});

	test("counts the copies that are in a slot already", () => {
		const donuts = copies(ITEMS.donuts, 3);
		const picked = new Set(donuts.slice(0, 2).map((item) => item.id));
		expect(stackCopies(donuts, picked)[0]?.inUse).toBe(2);
		expect(stackCopies(donuts)[0]?.inUse).toBe(0);
	});

	test("nothing in, nothing out", () => {
		expect(stackCopies([])).toEqual([]);
	});
});

describe("rows of a sheet", () => {
	test("one row per input, slots numbered across rows", () => {
		const rows = sheetRows(bp("combine-rare"));
		expect(rows.map((r) => [r.key, r.count, r.label])).toEqual([
			["in", 5, "5 Rare items"],
			["refined", 1, "Refined Dust"],
		]);
		expect(rows[1]?.slots[0]?.number).toBe(6);
	});

	test("a group of single items is one row", () => {
		const rows = sheetRows(bp("the-nine"));
		expect(rows).toHaveLength(1);
		expect(rows[0]?.count).toBe(9);
		expect(rows[0]?.label).toBe("One of each card of Series 1, The Nine");
	});

	test("the recipe in words", () => {
		expect(recipeText(bp("combine-rare"))).toBe("5 Rare items + Refined Dust");
		expect(recipeText(bp("legendary-forge"))).toBe(
			"5 Epic items + 3 × Refined Dust"
		);
		expect(recipeText(bp("the-nine"))).toBe("9 cards, one of each");
	});
});
