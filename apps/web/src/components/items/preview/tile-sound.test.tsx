/// <reference types="bun" />
// The play button of a sound item's tile (#7062): on every sound item, on no
// other, and never inside the link or button of the tile.
import { describe, expect, test } from "bun:test";
import type { CatalogRow } from "@hype/contracts/item-catalog-schemas";
import { SOUND_ITEM_TYPES } from "@hype/contracts/staff-item-kinds";

import { CatalogTile } from "@/components/item-catalog/catalog-tile";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { TileSound } from "./tile-sound";

const ID = "6b17c15cc0fdef37b62cd290";

const chip = (type: string, fn?: string) =>
	renderWithSwitches(
		<TileSound item={{ function: fn, itemId: ID, name: "Nope", type }} />,
		null
	);

const row = (type: string): CatalogRow => ({
	currency: "credits",
	description: "",
	effect: null,
	featured: false,
	giftable: true,
	id: ID,
	image: "/nope.png",
	legacyId: 15_000,
	levelRange: null,
	market: { listed: 0, lowest: null },
	marketable: true,
	name: "Nope",
	parentId: null,
	previewable: false,
	price: 100,
	quality: "Common",
	retired: false,
	sale: 0,
	salePrice: 100,
	season: null,
	set: null,
	slug: "nope",
	soldIn: "shop",
	sources: [],
	status: "now",
	tradable: true,
	type,
	typeExplanation: null,
});

describe("TileSound", () => {
	test("a tile of every sound type has the button", () => {
		for (const type of SOUND_ITEM_TYPES) {
			expect(chip(type)).toContain('aria-label="Play Nope"');
		}
		expect(chip("Say Sound", "nope")).toContain('aria-label="Play Nope"');
	});

	test("no other item has it", () => {
		expect(chip("Hat")).toBe("");
		expect(chip("Trail", "materials/trails/fire.vmt")).toBe("");
	});
});

describe("the item catalog", () => {
	test("plays a sound item beside its link", () => {
		const html = renderWithSwitches(
			<CatalogTile item={row("Spray Sound")} />,
			null
		);
		expect(html.indexOf("</a>")).toBeGreaterThan(0);
		expect(html.indexOf('aria-label="Play Nope"')).toBeGreaterThan(
			html.indexOf("</a>")
		);
	});

	test("has no button on other items", () => {
		expect(
			renderWithSwitches(<CatalogTile item={row("Badge")} />, null)
		).not.toContain("Play Nope");
	});
});
