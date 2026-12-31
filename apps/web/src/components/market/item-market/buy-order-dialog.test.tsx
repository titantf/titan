/// <reference types="bun" />
// The buy order form starts with the top order of now, one copy and no notice
// (#5858). The window makes the form anew each time it opens.
import { expect, test } from "bun:test";
import type { MarketItem } from "@hype/contracts/market";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { BuyOrderForm } from "./buy-order-dialog";

const ITEM: MarketItem = {
	description: "",
	id: "a1",
	image: "",
	legacyId: 7,
	name: "Magic Circle",
	price: 1000,
	quality: "Epic",
	type: "Taunt",
};

const PRICE = /<input[^>]*id="order-price"[^>]*>/;

const form = (suggested: number | null) =>
	renderWithSwitches(
		<BuyOrderForm
			credits={5000}
			item={ITEM}
			onBuyNow={() => undefined}
			onOpenChange={() => undefined}
			onSubmit={() => undefined}
			suggested={suggested}
		/>,
		null
	);

test("the price starts at the top order", () => {
	expect(form(1250).match(PRICE)?.[0]).toContain('value="12.50"');
	expect(form(300).match(PRICE)?.[0]).toContain('value="3.00"');
});

test("without an order the price is empty", () => {
	expect(form(null).match(PRICE)?.[0]).toContain('value=""');
});
