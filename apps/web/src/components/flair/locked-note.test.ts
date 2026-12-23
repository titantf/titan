/// <reference types="bun" />
// The Loadout's locked tiles (#1140): an item sold for credits opens its own
// shop item in the picker (#1525); an earned one says how to earn it.
import { describe, expect, test } from "bun:test";
import { FLAIR, flairPriceCents } from "@hype/contracts/flair-catalog";
import { siteItemOfLegacyId } from "@hype/contracts/site-items";
import { WARDROBE } from "@hype/contracts/wardrobe-catalog";

import { findSiteShopItem, siteShopRef } from "@/components/commerce/site-shop";

import { flairLockedNote, type LockedNote, wardrobeNote } from "./look-picker";

/** The shop entry of the item a note sells, if it sells one. */
const entryOf = ({ itemId }: LockedNote) => {
	const sold = siteItemOfLegacyId(itemId ? Number(itemId) : null);
	return sold ? findSiteShopItem(siteShopRef(sold.source, sold.id)) : undefined;
};

describe("locked tile notes", () => {
	test("a Flair item for sale opens its own shop item", () => {
		const sold = FLAIR.filter((i) => flairPriceCents(i) !== null);
		expect(sold.length).toBeGreaterThan(0);
		for (const item of sold) {
			const note = flairLockedNote(item, undefined);
			expect(note.text).toContain("Sold in the Shop for");
			expect(note.href).toBeUndefined();
			const entry = entryOf(note);
			expect(entry?.id).toBe(item.id);
			expect(entry?.priceCents).toBe(flairPriceCents(item) ?? -1);
		}
	});
	test("an earned Flair item says how to earn it, with no button", () => {
		const earned = FLAIR.filter((i) => flairPriceCents(i) === null);
		expect(earned.length).toBeGreaterThan(0);
		for (const item of earned) {
			const note = flairLockedNote(item, undefined);
			expect(note.text.length).toBeGreaterThan(0);
			expect(note.text).not.toContain("Shop");
			expect(note.href).toBeUndefined();
			expect(note.itemId).toBeUndefined();
		}
	});
	test("a Wardrobe item opens its shop item until owned", () => {
		for (const item of WARDROBE) {
			const locked = wardrobeNote(item, false);
			expect(locked.href).toBeUndefined();
			expect(entryOf(locked)?.id).toBe(item.id);
			const mine = wardrobeNote(item, true);
			expect(mine.href).toBe("/loadout?tab=cosmetics");
			expect(mine.itemId).toBeUndefined();
		}
	});
});
