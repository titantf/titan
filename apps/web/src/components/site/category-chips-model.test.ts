import { describe, expect, test } from "bun:test";

import {
	CHIPS_FOLDED,
	chipsFold,
	foldAt,
	shownChips,
} from "./category-chips-model";

const many = Array.from({ length: 30 }, (_, i) => `Type ${i}`);

describe("category chips fold behind Show all", () => {
	test("a long row shows the first chips until it is opened", () => {
		expect(shownChips(many, "Type 0", false)).toEqual(
			many.slice(0, CHIPS_FOLDED)
		);
		expect(shownChips(many, "Type 0", true)).toEqual(many);
	});

	test("the chosen category stays in view while folded", () => {
		expect(shownChips(many, "Type 20", false)).toEqual([
			...many.slice(0, CHIPS_FOLDED),
			"Type 20",
		]);
	});

	test("a category the row does not have adds nothing (Favourites on)", () => {
		expect(shownChips(many, "", false)).toEqual(many.slice(0, CHIPS_FOLDED));
	});

	test("a short row never folds, nor one that would hide a single chip", () => {
		const short = many.slice(0, CHIPS_FOLDED + 1);
		expect(chipsFold(short.length)).toBe(false);
		expect(shownChips(short, "Type 0", false)).toEqual(short);
		expect(chipsFold(CHIPS_FOLDED + 2)).toBe(true);
	});

	test("categories with nothing in them fold away (#1547)", () => {
		const row = ["Any", "Cosmetics", "Trail", "Medal", "Badge", "Weapon"];
		const counts = { Any: 3, Badge: 0, Medal: 2, Trail: 1, Weapon: 0 };
		for (const fold of [true, false]) {
			expect(foldAt(row, counts, fold)).toBe(4);
		}
		expect(shownChips(row, "Any", false, 4)).toEqual(row.slice(0, 4));
		expect(foldAt(["Any", "Trail"], { Any: 0, Trail: 0 }, true)).toBe(1);
	});

	test("without counts only a long row folds, and never in the sheet", () => {
		expect(foldAt(many, undefined, true)).toBe(CHIPS_FOLDED);
		expect(foldAt(many, undefined, false)).toBe(many.length);
	});
});
