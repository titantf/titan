import { describe, expect, test } from "bun:test";

import {
	FEATURED_ITEM_QUALITIES,
	FEATURED_ITEMS_AUTO,
	type FeaturedItem,
	featuredItemsShown,
	pickedItems,
} from "./featured-items";

const item = (id: string, quality: string): FeaturedItem => ({
	id,
	image: "",
	name: id,
	quality,
	type: "Cosmetic",
});

const OWNED = [
	item("mythic", "Mythic"),
	item("grand", "Grand"),
	item("titanium", "Titanium"),
	item("badge", "Common"),
	item("holy", "Holy"),
];
const ids = (items: readonly FeaturedItem[]) => items.map(({ id }) => id);

describe("featured items", () => {
	test("Mythic and every rarity above it can be featured, none below", () => {
		for (const quality of ["Mythic", "Holy", "Divine", "Grand", "Titanium"]) {
			expect(FEATURED_ITEM_QUALITIES).toContain(quality);
		}
		expect(FEATURED_ITEM_QUALITIES).not.toContain("Legendary");
	});

	test("no choice shows the rarest first", () => {
		const order = ["titanium", "grand", "holy", "mythic", "badge"];
		expect(ids(featuredItemsShown(OWNED, undefined))).toEqual(order);
		expect(ids(featuredItemsShown(OWNED, []))).toEqual(order);
	});

	test("the automatic set is cut after sorting, so the rarest always shows", () => {
		const many = Array.from({ length: FEATURED_ITEMS_AUTO + 5 }, (_, i) =>
			item(`m${i}`, "Mythic")
		);
		const shown = featuredItemsShown([...many, item("top", "Titanium")], null);
		expect(shown).toHaveLength(FEATURED_ITEMS_AUTO);
		expect(shown[0]?.id).toBe("top");
	});

	test("a choice shows in its own order, less what is gone", () => {
		const saved = ["holy", "sold", "badge"];
		expect(ids(pickedItems(OWNED, saved))).toEqual(["holy", "badge"]);
		expect(ids(featuredItemsShown(OWNED, saved))).toEqual(["holy", "badge"]);
	});

	test("a choice that is all gone falls back to the automatic set", () => {
		expect(featuredItemsShown(OWNED, ["sold"])).toHaveLength(OWNED.length);
	});
});
