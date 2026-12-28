/// <reference types="bun" />
// "Common Trading Card Series 1: E..." does not say which card was bought.
import { expect, test } from "bun:test";
import type { MarketItem } from "@hype/contracts/market";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { OrderItemCell } from "./order-item-cell";

const ITEM: MarketItem = {
	description: "",
	id: "a1",
	image: "",
	legacyId: null,
	name: "Trading Card Series 1: Engineer",
	price: 0,
	quality: "Common",
	type: "Trading Card",
};

const NAME = /<a class="([^"]*)"[^>]*>([^<]*)<\/a>/;

test("a row of My orders shows the whole name", () => {
	const html = renderWithSwitches(
		<OrderItemCell item={ITEM} note="Listing" />,
		null
	);
	const [, classes = "", text = ""] = html.match(NAME) ?? [];
	expect(text).toBe("Common Trading Card Series 1: Engineer");
	expect(classes).toContain("wrap-anywhere");
	expect(classes).not.toContain("truncate");
});
