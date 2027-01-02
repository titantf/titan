/// <reference types="bun" />
// What a press on a tile of the collection book does. Without a copy to slot
// in it opens the item's card, never the window with nothing to choose.
import { expect, test } from "bun:test";

import { CARD_ONLY } from "@/components/items/preview/hover-press";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { BookGrid, BookTile, WeaponsPanel } from "./collection-panels";
import type { CollectionItem } from "./types";

const noop = () => undefined;

const draw = (over: Partial<CollectionItem>) =>
	renderWithSwitches(
		<BookTile
			item={{
				available: false,
				image: "/card.png",
				itemId: "6b17c15cc0fdef37b62cd290",
				name: "Trading Card Series 1: Spy",
				owned: false,
				quality: "Rare",
				...over,
			}}
			onSlot={noop}
			onTakeOut={noop}
		/>,
		null
	);

test("a missing item you have no copy of opens its card", () => {
	const html = draw({});
	expect(html).toContain(CARD_ONLY);
	expect(html).toContain("data-item-hover");
});

test("an item in the backpack is slotted in, a slotted one taken out", () => {
	expect(draw({ available: true })).not.toContain(CARD_ONLY);
	expect(draw({ owned: true })).not.toContain(CARD_ONLY);
});

test("a sound item plays from its tile, had or not (#7062)", () => {
	const label = 'aria-label="Play Trading Card Series 1: Spy"';
	expect(draw({ soundType: "Battle Call" })).toContain(label);
	expect(draw({ owned: true, soundType: "Battle Call" })).toContain(label);
	expect(draw({})).not.toContain(label);
});

const many = Array.from(
	{ length: 500 },
	(_, i): CollectionItem => ({
		available: false,
		image: "/tag.png",
		itemId: `tag-${i}`,
		name: `Tag ${i}`,
		owned: false,
		quality: "Common",
	})
);
const tilesOf = (wanted?: string) =>
	renderWithSwitches(<BookGrid items={many} wanted={wanted} />, null).split(
		CARD_ONLY
	).length - 1;

test("a long section starts with its first tiles, a link's item among them", () => {
	expect(tilesOf()).toBe(60);
	expect(tilesOf("tag-9")).toBe(60);
	expect(tilesOf("tag-199")).toBe(200);
});

test("the weapons of a book are not called the visitor's own", () => {
	const weapons = many.slice(0, 1);
	const html = renderWithSwitches(
		<WeaponsPanel items={weapons} weapons={weapons} />,
		null
	);
	expect(html).toContain("Weapons from the Titan inventory.");
	expect(html).not.toContain("your Titan");
});
