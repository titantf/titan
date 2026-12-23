import { describe, expect, test } from "bun:test";

import { ITEM_QUALITIES } from "./items";
import { MEDAL_ITEMS, medalItemDef } from "./medal-items";
import { MEDAL_RARITIES, medalRarity } from "./medal-rarity";

describe("medal rarity", () => {
	test("every medal has a rarity above Common", () => {
		expect(MEDAL_ITEMS.length).toBeGreaterThan(100);
		for (const { id, quality } of MEDAL_ITEMS) {
			expect([id, MEDAL_RARITIES.includes(quality)]).toEqual([id, true]);
			expect(ITEM_QUALITIES.indexOf(quality)).toBeGreaterThan(
				ITEM_QUALITIES.indexOf("Common")
			);
		}
	});

	test("the rarities are listed lowest first", () => {
		const ranks = MEDAL_RARITIES.map((q) => ITEM_QUALITIES.indexOf(q));
		expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
	});

	test.each([
		["career-0-1", "Uncommon"],
		["career-5-3", "Rare"],
		["career-2-8", "Mythic"],
		["prestige-0-5", "Epic"],
		["prestige-4-1", "Mythic"],
		["season-spectrum-3", "Legendary"],
		["season-spectrum-4", "Mythic"],
		["season-rank-tin", "Rare"],
		["collector-cards-5", "Legendary"],
		["collector-items-complete", "Mythic"],
		["rebirth-1", "Rare"],
		["pass-number", "Rare"],
		["legacy-1", "Mythic"],
		["legacy-2", "Mythic"],
		["legacy-3", "Uncommon"],
	])("%s is %s", (id, quality) => {
		expect(medalItemDef(id)?.quality as string).toBe(quality);
	});

	test("a medal the table does not have is refused", () => {
		expect(() => medalRarity("career-0-9")).toThrow("no rarity");
	});
});
