/// <reference types="bun" />
// The price under a tile is also what the picker sorts by value.
import { expect, test } from "bun:test";

import { marketPickerItem } from "./market-picker";
import type { MarketItem } from "./types";

const ITEM: MarketItem = {
	description: "",
	id: "a1",
	image: "",
	legacyId: 7,
	name: "Magic Circle",
	price: 0,
	quality: "Epic",
	type: "Taunt",
};

const centsOf = (item: MarketItem) => marketPickerItem("row", item).valueCents;

test("the picker values an item at its shop price, in credits or gems", () => {
	expect(centsOf({ ...ITEM, price: 1000 })).toBe(1000);
	// 20 gems, in credits.
	expect(centsOf({ ...ITEM, shopValue: 600 })).toBe(600);
	expect(centsOf(ITEM)).toBeNull();
});
