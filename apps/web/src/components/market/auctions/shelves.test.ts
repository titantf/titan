/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	applyExpander,
	expanderConfirmText,
	expanderRefusedText,
	expanderShelves,
	expanderTooBigText,
	freeShelves,
	pickExpander,
	SHELF_RULES,
	shelfCount,
	shelfLabel,
	shelfState,
	shelvesFromBackpack,
} from "./shelves";

describe("shelf state", () => {
	test("free, last, full and over", () => {
		expect(shelfState({ total: 5, used: 0 })).toBe("free");
		expect(shelfState({ total: 5, used: 3 })).toBe("free");
		expect(shelfState({ total: 5, used: 4 })).toBe("last");
		expect(shelfState({ total: 5, used: 5 })).toBe("full");
		expect(shelfState({ total: 5, used: 7 })).toBe("over");
	});

	test("free shelves never go below zero", () => {
		expect(freeShelves({ total: 5, used: 3 })).toBe(2);
		expect(freeShelves({ total: 5, used: 7 })).toBe(0);
	});

	test("label", () => {
		expect(shelfLabel({ total: 5, used: 3 })).toBe("3 of 5 shelves used");
		expect(shelfLabel({ total: 1, used: 1 })).toBe("1 of 1 shelf used");
	});

	test("count", () => {
		expect(shelfCount(1)).toBe("1 shelf");
		expect(shelfCount(0)).toBe("0 shelves");
		expect(shelfCount(7)).toBe("7 shelves");
	});
});

describe("Shelf Expander", () => {
	test("Epic adds 1, Legendary adds 2, other items add nothing", () => {
		expect(expanderShelves("Epic")).toBe(1);
		expect(expanderShelves("Legendary")).toBe(2);
		expect(expanderShelves("Rare")).toBe(0);
		expect(applyExpander(5, "Epic")).toEqual({ ok: true, total: 6 });
		expect(applyExpander(5, "Legendary")).toEqual({ ok: true, total: 7 });
		expect(applyExpander(5, "Rare")).toEqual({
			ok: false,
			reason: "not-expander",
		});
	});

	test("refused above the cap, so the item is kept", () => {
		const { cap } = SHELF_RULES;
		expect(applyExpander(cap - 1, "Epic")).toEqual({ ok: true, total: cap });
		expect(applyExpander(cap, "Epic")).toEqual({ ok: false, reason: "cap" });
		expect(applyExpander(cap - 1, "Legendary")).toEqual({
			ok: false,
			reason: "cap",
		});
	});
});

describe("which expander to use", () => {
	const epic = { item: { quality: "Epic" } };
	const legendary = { item: { quality: "Legendary" } };

	test("the smallest one that fits", () => {
		expect(pickExpander([legendary, epic], 5)).toBe(epic);
		expect(pickExpander([legendary], 5)).toBe(legendary);
		expect(pickExpander([], 5)).toBeNull();
	});

	test("none when the stall is at the cap, or the only one is too big", () => {
		expect(pickExpander([epic, legendary], SHELF_RULES.cap)).toBeNull();
		expect(pickExpander([legendary], SHELF_RULES.cap - 1)).toBeNull();
		expect(pickExpander([legendary, epic], SHELF_RULES.cap - 1)).toBe(epic);
	});
});

describe("what the expander dialog says", () => {
	test("shelves, credits, the item and what is left", () => {
		const text = expanderConfirmText({ total: 5, used: 5 }, "Legendary", 2);
		expect(text).toStartWith("Your stall goes from 5 to 7 shelves for good.");
		expect(text).toContain("It costs no credits.");
		expect(text).toContain("The Legendary Shelf Expander is used up");
		expect(text).toContain("You have 2, 1 is left after this.");
		expect(text).toEndWith("2 shelves are free after this.");
		expect(expanderConfirmText({ total: 5, used: 3 }, "Epic", 1)).toContain(
			"It is your last one."
		);
	});

	test("over the limit, an expander may not be enough", () => {
		expect(expanderConfirmText({ total: 5, used: 7 }, "Epic", 3)).toContain(
			"still have 1 more listing than shelves"
		);
		expect(expanderConfirmText({ total: 5, used: 6 }, "Epic", 3)).toContain(
			"Every shelf is still in use"
		);
		expect(
			expanderConfirmText({ total: 5, used: 6 }, "Legendary", 3)
		).toEndWith("1 shelf is free after this.");
	});

	test("an owned expander too big for the room left", () => {
		const legendary = { item: { quality: "Legendary" } };
		const epic = { item: { quality: "Epic" } };
		const { cap } = SHELF_RULES;
		expect(expanderTooBigText([legendary], cap - 1)).toBe(
			`Yours adds more than the 1 shelf left before the ${cap} shelf limit, so it stays in your inventory. The Epic kind adds 1 shelf and fits.`
		);
		expect(expanderTooBigText([legendary, epic], cap - 1)).toBeNull();
		expect(expanderTooBigText([], cap - 1)).toBeNull();
		expect(expanderTooBigText([legendary], cap)).toBeNull();
	});

	test("a refusal says nothing was used", () => {
		expect(expanderRefusedText("cap")).toContain("still in your inventory");
		expect(expanderRefusedText("not-expander")).toContain("Nothing was used");
	});
});

describe("old backpack slots", () => {
	test("every 100 extra slots are one shelf, up to the cap", () => {
		expect(shelvesFromBackpack(0)).toBe(5);
		expect(shelvesFromBackpack(99)).toBe(5);
		expect(shelvesFromBackpack(300)).toBe(8);
		expect(shelvesFromBackpack(30_000)).toBe(SHELF_RULES.cap);
		expect(shelvesFromBackpack(-50)).toBe(5);
	});
});
