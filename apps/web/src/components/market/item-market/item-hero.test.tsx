/// <reference types="bun" />
// The item page is the one place with an item's whole description, and its
// last line is often the one that counts ("Wears off after 60 seconds.").
import { expect, test } from "bun:test";
import type { MarketItem } from "@hype/contracts/market";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { ItemHero } from "./item-hero";

const LAST = "Wears off after 60 seconds.";

const ITEM: MarketItem = {
	description: `${"A long first line that wraps on a phone. ".repeat(6)}\n\n${LAST}`,
	id: "a1",
	image: "",
	legacyId: 7,
	name: "Magic Circle",
	price: 0,
	quality: "Epic",
	type: "Taunt",
};

const DESCRIPTION = /<p class="([^"]*whitespace-pre-line[^"]*)">([^<]*)<\/p>/;

test("the item page shows every line of the description", () => {
	const html = renderWithSwitches(
		<ItemHero
			cheapest={undefined}
			count="0"
			item={ITEM}
			onBuy={() => undefined}
			pending={false}
			viewer={null}
		/>,
		null
	);
	const [, classes = "", text = ""] = html.match(DESCRIPTION) ?? [];
	expect(text).toContain(LAST);
	expect(classes).not.toContain("line-clamp");
});
