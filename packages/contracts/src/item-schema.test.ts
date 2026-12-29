import { describe, expect, test } from "bun:test";

import { GIFT_WRAP_FUNCTION } from "./gift-wrap";
import {
	ITEM_LEVEL_MAX,
	ITEM_TYPE_EXPLANATIONS,
	isKeepsakeItem,
	itemLevelLabel,
	itemLevelRange,
	itemLevelRangeLabel,
	itemTypeExplanation,
	REWARD_TYPES,
} from "./item-schema";
import { TITLE_ITEM_TYPE } from "./player-titles";
import { SITE_LOOK_TYPES } from "./site-items";
import { TIME_CAPSULE_FUNCTION } from "./time-capsule";

/** The map entry itself, failing loudly when the key is missing. */
function entry(key: string): string {
	const text = ITEM_TYPE_EXPLANATIONS[key];
	if (!text) {
		throw new Error(`no explanation for ${key}`);
	}
	return text;
}

describe("isKeepsakeItem", () => {
	test("badges, medals and bounty heads, new kinds of them too", () => {
		for (const type of [
			"Badge",
			"Bounty Head",
			"Medal",
			" Medal ",
			"Limited Badge",
		]) {
			expect(isKeepsakeItem({ type })).toBe(true);
		}
	});

	test("a pet, but not what it eats or hatches from", () => {
		expect(isKeepsakeItem({ type: "Pet" })).toBe(true);
		expect(isKeepsakeItem({ type: "Pet Egg" })).toBe(false);
		expect(isKeepsakeItem({ type: "Pet Food" })).toBe(false);
	});

	test("an awarded title, but not one without a title key (#2019)", () => {
		const type = TITLE_ITEM_TYPE;
		expect(isKeepsakeItem({ titleKey: "contributor.5", type })).toBe(true);
		for (const titleKey of ["", null, undefined]) {
			expect(isKeepsakeItem({ titleKey, type })).toBe(false);
		}
	});

	test("a title, name tag or site look that is only earned (#2019)", () => {
		const off = { isGiftable: false, isMarketable: false, isTradable: false };
		for (const type of REWARD_TYPES) {
			const reward = { ...off, price: 0, type };
			expect(isKeepsakeItem(reward)).toBe(true);
			expect(isKeepsakeItem({ ...reward, price: 500 })).toBe(false);
			expect(isKeepsakeItem({ price: 0, type })).toBe(false);
			for (const open of Object.keys(off)) {
				expect(isKeepsakeItem({ ...reward, [open]: true })).toBe(false);
				expect(isKeepsakeItem({ ...reward, [open]: undefined })).toBe(false);
			}
		}
		expect(isKeepsakeItem({ ...off, price: 0, type: "Chat Bubble" })).toBe(
			false
		);
	});

	test("no other type", () => {
		for (const type of ["Emote", "Event Coin", "Trash", "", null, undefined]) {
			expect(isKeepsakeItem({ type })).toBe(false);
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

	test("a robot head no longer says it stays with its owner (#1718)", () => {
		expect(entry("Robot Head")).not.toContain("stays with you");
		expect(entry("Bounty Head")).toContain("stays with you");
	});

	test("a head can be from a boss of any mode, not only from a robot (#4910)", () => {
		expect(entry("Robot Head")).toContain("a robot or a boss");
		expect(entry("Robot Head")).not.toContain("Mann vs. Machine");
	});

	test("unknown, empty and inherited keys have none", () => {
		expect(itemTypeExplanation("Spaceship")).toBeNull();
		expect(itemTypeExplanation("")).toBeNull();
		expect(itemTypeExplanation(null)).toBeNull();
		expect(itemTypeExplanation("toString")).toBeNull();
	});

	test("a Gift Wrap is a Consumable that is used on the website", () => {
		const text = itemTypeExplanation("Consumable", GIFT_WRAP_FUNCTION);
		expect(text).toContain("on the website, not in game");
		expect(itemTypeExplanation("Consumable", "Item_Other")).toBe(
			entry("Consumable")
		);
	});

	test("Explosion is a blast with any taunt, the other Taunt Music a track (#2277)", () => {
		expect(itemTypeExplanation("Taunt Reaction", "143")).toContain("blast");
		expect(itemTypeExplanation("Taunt Reaction", "1424")).toBe(
			entry("Taunt Reaction")
		);
		expect(entry("Taunt Reaction")).toContain("Shred Alert or the Disco Fever");
		expect(itemTypeExplanation("Battle Call", "143")).toBe(
			entry("Battle Call")
		);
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

	test("a look worn on the website has none (#1781)", () => {
		for (const type of SITE_LOOK_TYPES) {
			expect(itemLevelRange({ maxLevel: 100, minLevel: 1, type })).toBeNull();
			expect(itemLevelLabel(42, type)).toBe(type);
		}
		expect(itemLevelRange({ minLevel: 7, type: "Trail" })).toEqual({
			max: 7,
			min: 7,
		});
	});
});

describe("Time Capsule (#2421)", () => {
	test("says it gives two items, and another chest still says one", () => {
		expect(itemTypeExplanation("Chest", TIME_CAPSULE_FUNCTION)).toContain(
			"two random items"
		);
		expect(itemTypeExplanation("Chest", "Chest")).toBe(entry("Chest"));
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
