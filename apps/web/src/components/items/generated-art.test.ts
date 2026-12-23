import { describe, expect, test } from "bun:test";

import { ITEM_IMAGE_UNKNOWN, itemImageUrl } from "@hype/contracts/items";

import { bareName, paintedArt } from "./generated-art";

describe("paintedArt", () => {
	test("an item with no picture gets its painted art by name", () => {
		expect(paintedArt("", "Kick Yourself")).toBe(
			"/art/items/kick-yourself.webp"
		);
		expect(paintedArt(null, "Slender Special Round Disc")).toBe(
			"/art/items/slender-disc.webp"
		);
	});

	test("the server's ? placeholder counts as no picture (#1041)", () => {
		expect(paintedArt(ITEM_IMAGE_UNKNOWN, "Kick Yourself")).toBe(
			"/art/items/kick-yourself.webp"
		);
		expect(paintedArt(itemImageUrl(""), "Slender Special Round Disc")).toBe(
			"/art/items/slender-disc.webp"
		);
		expect(paintedArt("images/items/unknown.gif", "Bank Note")).toBe(
			"/art/items/bank-note.webp"
		);
	});

	test("an item with its own picture keeps it", () => {
		expect(paintedArt("images/items/hat.png", "Kick Yourself")).toBeNull();
		expect(paintedArt(ITEM_IMAGE_UNKNOWN, "Some Other Item")).toBeNull();
	});

	test("a redrawn legacy picture gets its new art", () => {
		expect(paintedArt("/assets/images/items/gems.png", "Gems")).toBe(
			"/art/currency/gems.webp"
		);
	});
});

describe("bareName", () => {
	test("only the words of a tag are printed on it (#1496)", () => {
		expect(bareName("Name Tag: Esquire")).toBe("Esquire");
		expect(bareName("Legendary Limited Name Tag: Frosty")).toBe("Frosty");
		expect(bareName("Mythic Limited Name Tag: GG: EZ")).toBe("GG: EZ");
	});

	test("a song keeps its artist and title", () => {
		expect(bareName("REM: a-ha - Take On Me")).toBe("a-ha - Take On Me");
	});
});
