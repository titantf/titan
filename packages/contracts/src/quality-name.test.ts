/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { bulkDropName } from "./bulk-drop-name";
import { CHEMISTRY_RARITIES, chemistrySetName } from "./chemistry-rules";
import { qualityBefore, qualityName } from "./quality-name";

describe("an item's rarity before its name", () => {
	test("goes before a name that does not say it", () => {
		expect(qualityName("Rare", "Party Hat")).toBe("Rare Party Hat");
		expect(qualityName("Rare", "Rarely Seen")).toBe("Rare Rarely Seen");
	});

	test("is said once for every Chemistry Set", () => {
		for (const rarity of CHEMISTRY_RARITIES) {
			const name = chemistrySetName(rarity, "Fire Trail");
			expect(qualityName(rarity, name)).toBe(name);
			expect(qualityBefore(rarity, name)).toBe("");
		}
	});

	test("adds no space for an item without a rarity", () => {
		expect(qualityName("", "Party Hat")).toBe("Party Hat");
		expect(qualityName(null, "Party Hat")).toBe("Party Hat");
	});

	test("is said once in what a bulk job gave", () => {
		const name = chemistrySetName("Holy", "Fire Trail");
		const drop = {
			item: { name, quality: "Holy" },
		} as Parameters<typeof bulkDropName>[0];
		expect(bulkDropName(drop)).toBe("Holy Chemistry Set: Fire Trail");
	});
});
