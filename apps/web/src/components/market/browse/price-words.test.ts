/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { plainEnglish } from "@/i18n/translate";

import {
	amountError,
	capWords,
	comparePrice,
	creditPrice,
	dollarField,
	listingCap,
	overCap,
	stackLabel,
	suggestedPrices,
	undercut,
	wantedProgress,
} from "./price-words";

describe("amountError", () => {
	test("an amount with at most two decimals is a price", () => {
		for (const price of ["4", "4.2", "4.25", "0.01"]) {
			expect(amountError(price)).toBeNull();
		}
	});

	test("nothing, zero and less than zero are not above $0", () => {
		for (const price of ["", "0", "0.00", "-3"]) {
			expect(amountError(price)).toBe("Enter a price above $0.");
		}
	});

	test("a third decimal is named as the fault, not the size", () => {
		for (const price of ["9.999", "0.001"]) {
			expect(amountError(price)).toBe("Use at most two decimals, like 4.25.");
		}
	});
});

describe("comparePrice", () => {
	test("the lowest listing, and one that shares its price, read Lowest", () => {
		expect(comparePrice(410, 410)).toEqual({
			diff: 0,
			kind: "lowest",
			label: "Lowest",
		});
		expect(comparePrice(400, 410)?.kind).toBe("lowest");
	});

	test("a dearer listing shows how much more it costs", () => {
		expect(comparePrice(450, 410)).toEqual({
			diff: 40,
			kind: "above",
			label: "+$0.40 credits",
		});
		expect(comparePrice(123_456, 100)?.label).toBe("+$1,233.56 credits");
	});

	test("nothing to compare with", () => {
		expect(comparePrice(410, null)).toBeNull();
		expect(comparePrice(410, undefined)).toBeNull();
		expect(comparePrice(410, 0)).toBeNull();
		// The credits on top of an item trade are not a price to compare.
		expect(comparePrice(0, 410)).toBeNull();
	});
});

describe("listingCap and the cap in words", () => {
	test("twice the shop price; none without a shop price", () => {
		expect(listingCap(1000)).toBe(2000);
		expect(listingCap(0)).toBeNull();
	});

	test("a price in gems counts for what it is worth (#233)", () => {
		expect(creditPrice({ price: 1000 })).toBe(1000);
		expect(creditPrice({ price: 0, shopValue: 600 })).toBe(600);
		expect(capWords(600, "Rare", plainEnglish, true)).toBe(
			"The most you can ask is $12.00 credits: twice what its shop price in gems is worth."
		);
	});

	test("overCap only when both are known", () => {
		expect(overCap(2001, 2000)).toBe(true);
		expect(overCap(2000, 2000)).toBe(false);
		expect(overCap(null, 2000)).toBe(false);
		expect(overCap(999_999, null)).toBe(false);
	});

	test("plain words", () => {
		expect(capWords(1000)).toBe(
			"The most you can ask is $20.00 credits: twice the shop price of $10.00 credits."
		);
		expect(capWords(0)).toContain("no upper limit");
		// Titanium items are capped by the server from their base item.
		expect(capWords(0, "Titanium")).toContain("the item it was made from");
		expect(capWords(1000, "Titanium")).toContain("$20.00");
		// So are crafted copies; a Chemistry Set has a limit by its rarity.
		for (const quality of ["Holy", "Divine", "Grand", "Sacred"]) {
			expect(capWords(0, quality)).toContain("A crafted item");
		}
		expect(capWords(1000, "Sacred")).toContain("$20.00");
	});
});

describe("undercut", () => {
	test("1% under, rounded down to a cent", () => {
		expect(undercut(1000)).toBe(990);
		expect(undercut(410)).toBe(405);
		expect(undercut(50)).toBe(49);
		expect(undercut(2)).toBe(1);
	});

	test("one cent cannot be undercut", () => {
		expect(undercut(1)).toBeNull();
	});
});

describe("suggestedPrices", () => {
	test("match lowest, undercut by 1%, last sale", () => {
		expect(suggestedPrices({ cap: 2000, lastSale: 380, lowest: 410 })).toEqual([
			{ cents: 410, id: "match", label: "Match lowest" },
			{ cents: 405, id: "undercut", label: "Undercut by 1%" },
			{ cents: 380, id: "last", label: "Last sale" },
		]);
	});

	test("nothing listed: only the last sale; nothing known: no chips", () => {
		expect(suggestedPrices({ cap: null, lastSale: 380, lowest: null })).toEqual(
			[{ cents: 380, id: "last", label: "Last sale" }]
		);
		expect(
			suggestedPrices({ cap: 2000, lastSale: null, lowest: null })
		).toEqual([]);
	});

	test("a price is offered once", () => {
		expect(
			suggestedPrices({ cap: null, lastSale: 410, lowest: 410 }).map(
				(s) => s.id
			)
		).toEqual(["match", "undercut"]);
		expect(
			suggestedPrices({ cap: null, lastSale: 1, lowest: 1 }).map((s) => s.id)
		).toEqual(["match"]);
	});

	test("every chip is held at the cap", () => {
		// Old listings above a lowered cap: all three would be refused as typed.
		expect(suggestedPrices({ cap: 300, lastSale: 380, lowest: 410 })).toEqual([
			{ cents: 300, id: "match", label: "Match lowest" },
		]);
		expect(suggestedPrices({ cap: 400, lastSale: 380, lowest: 410 })).toEqual([
			{ cents: 400, id: "match", label: "Match lowest" },
			{ cents: 380, id: "last", label: "Last sale" },
		]);
	});
});

describe("dollarField", () => {
	test("cents as the text of a dollar field", () => {
		expect(dollarField(410)).toBe("4.10");
		expect(dollarField(5)).toBe("0.05");
		expect(dollarField(100_000)).toBe("1000.00");
	});
});

describe("wantedProgress", () => {
	test("counts copies, never more than a want asks for", () => {
		expect(
			wantedProgress([
				{ have: 5, quantity: 2 },
				{ have: 0, quantity: 1 },
			])
		).toEqual({ label: "You have 2 of 3", needed: 3, owned: 2 });
	});

	test("everything owned", () => {
		expect(wantedProgress([{ have: 1, quantity: 1 }])?.label).toBe(
			"You have it"
		);
		expect(
			wantedProgress([
				{ have: 2, quantity: 2 },
				{ have: 9, quantity: 1 },
			])?.label
		).toBe("You have all 3");
	});

	test("signed out or unknown counts as none; no wants, no line", () => {
		expect(wantedProgress([{ quantity: 2 }])?.label).toBe("You have 0 of 2");
		expect(wantedProgress([{ have: -3, quantity: 1 }])?.owned).toBe(0);
		expect(wantedProgress([])).toBeNull();
	});
});

describe("stackLabel", () => {
	test("only a stack gets a label", () => {
		expect(stackLabel(3)).toBe("Stack of 3");
		expect(stackLabel(1)).toBeNull();
		expect(stackLabel(undefined)).toBeNull();
	});
});
