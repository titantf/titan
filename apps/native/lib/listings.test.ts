/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import { capHint, forItemsNote, listingCap, wantsLine } from "./listings";

const item = { price: 1000, quality: "Rare" };

describe("the most a seller can ask", () => {
	test("twice the shop price", () => {
		expect(listingCap(item)).toBe(2000);
		expect(capHint(item)).toContain("times the shop price of");
	});

	test("an item sold for gems has a limit too", () => {
		const gems = { price: 0, quality: "Rare", shopValue: 600 };
		expect(listingCap(gems)).toBe(1200);
		expect(capHint(gems)).toContain("what its shop price in gems is worth");
	});

	test("no limit for an item the shop does not sell", () => {
		const unsold = { price: 0, quality: "Rare" };
		expect(listingCap(unsold)).toBeNull();
		expect(capHint(unsold)).toContain("no upper limit");
		expect(capHint({ ...unsold, quality: "Titanium" })).toContain("Titanium");
		expect(capHint({ ...unsold, quality: "Divine" })).toContain("crafted");
	});
});

describe("a listing that asks for items", () => {
	test("names what the seller wants", () => {
		expect(
			wantsLine({
				forItems: true,
				wants: [
					{ item: { name: "Party Hat" }, quantity: 2 },
					{ item: { name: "Trail" }, quantity: 1 },
				],
			})
		).toBe("Asks for 2× Party Hat, Trail");
		expect(wantsLine({ forItems: false, wants: [] })).toBeNull();
	});

	test("the item page counts them", () => {
		expect(forItemsNote(0)).toBeNull();
		expect(forItemsNote(1)).toContain("1 seller asks");
		expect(forItemsNote(3)).toContain("3 sellers ask");
		expect(forItemsNote(50, true)).toContain("50+ sellers ask");
	});
});
