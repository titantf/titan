import { describe, expect, test } from "bun:test";
import { medalRarity } from "@hype/contracts/medal-rarity";

import { medalCollection } from "./medal-catalog";
import { isMedalOrder, isMedalRarity, orderMedals } from "./medal-order";

const families = medalCollection({
	flair: null,
	levels: null,
	progress: null,
	seasonList: [],
	seasons: null,
	years: null,
});
const ids = (groups: typeof families) =>
	groups.flatMap((g) => g.medals.map((m) => m.id));

describe("the order of the medal page", () => {
	test("by family is the collection as it is", () => {
		expect(orderMedals(families, "family")).toEqual(families);
	});

	test("by rarity has one group per rarity, with every medal once", () => {
		const rarest = orderMedals(families, "rarest");
		expect(rarest.map((g) => g.title)).toEqual([
			"Mythic",
			"Legendary",
			"Epic",
			"Rare",
			"Uncommon",
		]);
		for (const g of rarest) {
			expect(g.medals.every((m) => medalRarity(m.id) === g.title)).toBe(true);
		}
		expect(ids(rarest).sort()).toEqual(ids(families).sort());
		const last = orderMedals(families, "common").map((g) => g.title);
		expect(last).toEqual(rarest.map((g) => g.title).reverse());
	});

	test("the address takes known values only", () => {
		expect(isMedalOrder("rarest")).toBe(true);
		expect(isMedalOrder("price")).toBe(false);
		expect(isMedalRarity("Epic")).toBe(true);
		expect(isMedalRarity("Common")).toBe(false);
		expect(isMedalRarity(null)).toBe(false);
	});
});
