/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	brandCardOf,
	brandCardStill,
	codeRewardCard,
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
