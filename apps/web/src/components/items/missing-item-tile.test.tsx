/// <reference types="bun" />
// An item you do not have keeps its preview card: the card says how to get it.
// Taking the Shiny light off such a tile must not take the card off too.
import { expect, test } from "bun:test";
import type { ReactNode } from "react";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { ItemTile } from "./item-tile";
import { CARD_ONLY } from "./preview/hover-press";

const HOVER = "data-item-hover";
const SHINY = "data-shiny";
const card = {
	itemId: "a1",
	name: "Trading Card Series 1: Spy",
	quality: "Rare",
	type: "Trading Card",
};

const draw = (tile: ReactNode) => renderWithSwitches(tile, null);

test("an item you do not have opens its card, also on a tap", () => {
	const html = draw(<ItemTile item={card} missing />);
	expect(html).toContain(HOVER);
	expect(html).toContain(CARD_ONLY);
});

test("a missing Shiny item has its card, without the light and star", () => {
	const shiny = { ...card, shiny: true };
	const html = draw(<ItemTile item={shiny} missing />);
	expect(html).toContain(HOVER);
	expect(html).not.toContain(SHINY);
	expect(draw(<ItemTile item={shiny} />)).toContain(SHINY);
});

test("a present of someone else still gives no card away", () => {
	const wrap = { at: "2026-12-24T00:00:00.000Z", by: null, self: false };
	expect(draw(<ItemTile item={{ ...card, wrap }} />)).not.toContain(HOVER);
});
