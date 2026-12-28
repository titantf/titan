/// <reference types="bun" />
// The tape moves, so a name never has to be cut to fit: "Trading Card
// Series 1: E..." is the same for four cards.
import { expect, test } from "bun:test";
import type { PulseSale } from "@hype/contracts/market-browse";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { MarketTicker } from "./market-ticker";

const NAME = "Trading Card Series 1: Engineer";

const SALE: PulseSale = {
	approximate: false,
	id: "s1",
	item: {
		description: "",
		id: "a1",
		image: "",
		legacyId: null,
		name: NAME,
		price: 0,
		quality: "Common",
		type: "Trading Card",
	},
	price: 2500,
	soldAt: "2026-12-01T12:00:00.000Z",
};

test("the tape shows the whole name on one line", () => {
	const html = renderWithSwitches(<MarketTicker sales={[SALE]} />, null);
	expect(html).toContain(`<span class="whitespace-nowrap">${NAME}</span>`);
});
