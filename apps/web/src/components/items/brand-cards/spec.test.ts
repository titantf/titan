/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	brandCardOf,
	brandCardStill,
	cardPlace,
	cardStill,
	codeRewardCard,
	drawnWithPage,
	giftMaterial,
	giftValue,
} from "./spec";

describe("brand cards", () => {
	test("finds our cards by legacy picture or function", () => {
		expect(brandCardOf("images/items/titanplus_accesspass.png", "x")).toEqual({
			kind: "plus",
		});
		expect(
			brandCardOf(
				"https://cdn.example/assets/images/items/giftcards.png",
				"$25 Gift Card"
			)
		).toEqual({ kind: "gift", material: "red", value: 25 });
		expect(brandCardOf(null, "Gift", "Item_Gift1000")).toEqual({
			kind: "gift",
			material: "holo",
			value: 1000,
		});
		expect(brandCardOf("images/items/hat.png", "$5 Hat")).toBeNull();
	});

	test("reads the value from the function first, then the name", () => {
		expect(giftValue("$5 Gift Card", "Item_Gift10")).toBe(10);
		expect(giftValue("$1,000 Gift Card")).toBe(1000);
		expect(giftValue("Gift Card")).toBeNull();
	});

	test("one material per step of the ladder", () => {
		expect(giftMaterial(5)).toBe("blue");
		expect(giftMaterial(10)).toBe("yellow");
		expect(giftMaterial(49)).toBe("red");
		expect(giftMaterial(200)).toBe("gold");
		expect(giftMaterial(500)).toBe("obsidian");
		expect(giftMaterial(null)).toBe("blue");
	});

	test("stills per value, the plain card for other values", () => {
		const gift = "images/items/giftcards.png";
		expect(brandCardStill(gift, "$25 Gift Card")).toBe(
			"/art/brand-cards/gift-card-25.png"
		);
		expect(brandCardStill(gift, "$30 Gift Card")).toBe(
			"/art/brand-cards/gift-card.png"
		);
		expect(brandCardStill("images/items/titanplus_accesspass.png")).toBe(
			"/art/brand-cards/titan-plus-pass.png"
		);
		expect(brandCardStill("images/items/hat.png")).toBeNull();
	});

	test("the still of each card (#1459)", () => {
		const plus = { kind: "plus" } as const;
		const gift = (value: number | null) =>
			({ kind: "gift", material: giftMaterial(value), value }) as const;
		expect(cardStill(plus)).toBe("/art/brand-cards/titan-plus-pass.png");
		expect(cardStill(gift(25))).toBe("/art/brand-cards/gift-card-25.png");
		expect(cardStill(gift(null))).toBe("/art/brand-cards/gift-card.png");
		// $30 has no still: its own value is drawn, not a card without one.
		expect(cardStill(gift(30))).toBeNull();
		expect(cardStill(null)).toBeNull();
	});

	test("a small tile, a tile and a large card", () => {
		expect([32, 56, 96, 144, 160, 200].map(cardPlace)).toEqual([
			"flat",
			"flat",
			"tile",
			"tile",
			"tile",
			"large",
		]);
	});

	test("an important card in a tile keeps its still", () => {
		const important = { hasStill: true, priority: true };
		expect(drawnWithPage("tile", important)).toBe(false);
		expect(drawnWithPage("large", important)).toBe(true);
		expect(drawnWithPage("tile", { hasStill: false, priority: true })).toBe(
			true
		);
		expect(drawnWithPage("large", { hasStill: true, priority: false })).toBe(
			false
		);
	});

	test("redeemed code rewards", () => {
		expect(codeRewardCard("$25")).toEqual({
			spec: { kind: "gift", material: "red", value: 25 },
			title: "$25 added",
		});
		expect(codeRewardCard("$12.5")?.spec).toEqual({
			kind: "gift",
			material: "blue",
			value: null,
		});
		expect(codeRewardCard("1 Month(s) Titan Plus")?.title).toBe(
			"Titan+ for 1 month"
		);
		expect(codeRewardCard("500 Gems")).toBeNull();
	});
});
