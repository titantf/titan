import { describe, expect, test } from "bun:test";

import {
	ITEM_LEVEL_MAX,
	ITEM_TYPE_EXPLANATIONS,
	isKeepsakeItemType,
	itemLevelLabel,
	itemLevelRange,
	itemLevelRangeLabel,
	itemTypeExplanation,
} from "./item-schema";

/** The map entry itself, failing loudly when the key is missing. */
function entry(key: string): string {
	const text = ITEM_TYPE_EXPLANATIONS[key];
	if (!text) {
		throw new Error(`no explanation for ${key}`);
	}
	return text;
}

describe("isKeepsakeItemType", () => {
	test("badges, medals and bounty heads, new kinds of them too", () => {
		for (const type of [
			"Badge",
			"Bounty Head",
			"Medal",
			" Medal ",
			"Limited Badge",
		]) {
			expect(isKeepsakeItemType(type)).toBe(true);
		}
	});

	test("no other type", () => {
		for (const type of ["Emote", "Event Coin", "Trash", "", null, undefined]) {
			expect(isKeepsakeItemType(type)).toBe(false);
		}
	});
});

describe("itemTypeExplanation", () => {
	test("exact type", () => {
		expect(itemTypeExplanation("Trail")).toBe(entry("Trail"));
	});

	test("compound types use the longest matching key", () => {
		expect(itemTypeExplanation("Limited Name Tag")).toBe(entry("Name Tag"));
		expect(itemTypeExplanation("Name Dye")).toBe(entry("Name Dye"));
	});

	test("unknown, empty and inherited keys have none", () => {
		expect(itemTypeExplanation("Spaceship")).toBeNull();
		expect(itemTypeExplanation("")).toBeNull();
		expect(itemTypeExplanation(null)).toBeNull();
		expect(itemTypeExplanation("toString")).toBeNull();
	});

	test("no text carries an em dash", () => {
		for (const text of Object.values(ITEM_TYPE_EXPLANATIONS)) {
			expect(text.includes("—")).toBe(false);
		}
	});
});

describe("itemLevelRange", () => {
	test("0 and 0 or missing: no level", () => {
		expect(itemLevelRange({ maxLevel: 0, minLevel: 0 })).toBeNull();
		expect(itemLevelRange({})).toBeNull();
		expect(itemLevelRange({ maxLevel: null, minLevel: -5 })).toBeNull();
	});

	test("one end set: fixed level", () => {
		expect(itemLevelRange({ minLevel: 7 })).toEqual({ max: 7, min: 7 });
		expect(itemLevelRange({ maxLevel: 9, minLevel: 0 })).toEqual({
			max: 9,
			min: 9,
		});
	});

	test("range is ordered, clamped and whole", () => {
		expect(itemLevelRange({ maxLevel: 5, minLevel: 50 })).toEqual({
			max: 50,
			min: 5,
		});
		expect(itemLevelRange({ maxLevel: 999, minLevel: 1.9 })).toEqual({
			max: ITEM_LEVEL_MAX,
			min: 1,
		});
		expect(
			itemLevelRange({ maxLevel: Number.POSITIVE_INFINITY, minLevel: 3 })
		).toEqual({ max: 3, min: 3 });
	});
});

describe("labels", () => {
	test("TF2 style level label", () => {
		expect(itemLevelLabel(42, "Trail")).toBe("Level 42 Trail");
		expect(itemLevelLabel(null, "Trail")).toBe("Trail");
		expect(itemLevelLabel(0, "Trail")).toBe("Trail");
	});

	test("range label", () => {
		expect(itemLevelRangeLabel({ max: 100, min: 1 })).toBe("Level 1-100");
		expect(itemLevelRangeLabel({ max: 5, min: 5 })).toBe("Level 5");
		expect(itemLevelRangeLabel(null)).toBeNull();
	});
});
