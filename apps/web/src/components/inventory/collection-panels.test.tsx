/// <reference types="bun" />
// What a press on a tile of the collection book does. Without a copy to slot
// in it opens the item's card, never the window with nothing to choose.
import { expect, test } from "bun:test";

import { CARD_ONLY } from "@/components/items/preview/hover-press";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { BookTile } from "./collection-panels";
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
