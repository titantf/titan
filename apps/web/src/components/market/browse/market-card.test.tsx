/// <reference types="bun" />
// Many items of a kind start with the same words ("Trading Card Series 1: "):
// on one line of a phone's card they all read the same, so a name has two.
import { expect, test } from "bun:test";
import type { MarketItem } from "@hype/contracts/market";
import type { BrowseGroup } from "@hype/contracts/market-browse";

import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { lineEm } from "./card-price";
import { MarketCard } from "./market-card";
import { ShelfCard } from "./shelf";

const ITEM: MarketItem = {
	description: "",
	id: "a1",
	image: "",
	legacyId: null,
	name: "Trading Card Series 1: Soldier",
	price: 0,
	quality: "Common",
	type: "Trading Card",
};

const GROUP: BrowseGroup = {
	count: 1,
	forItemsCount: 0,
	item: ITEM,
	listedAt: "2026-12-01T12:00:00.000Z",
	median24h: null,
	minPrice: 2500,
	spark: [],
	topOrder: null,
	volume24h: 0,
};

const MARKS = /[.,]/g;
const NAME_CLASS = /<p class="([^"]*)" title="Trading Card Series 1: Soldier">/;

test("a card of the grid and of a shelf has two lines for the name", () => {
	for (const card of [
		<MarketCard group={GROUP} key="grid" />,
		<ShelfCard item={ITEM} key="shelf" value="12" />,
	]) {
		const html = renderWithSwitches(card, null);
		const classes = html.match(NAME_CLASS)?.[1]?.split(" ") ?? [];
		expect(classes).toContain("line-clamp-2");
		expect(classes).not.toContain("truncate");
	}
});

test("the market data is above the price, so a row's prices are level", () => {
	for (const [patch, line] of [
		[{ median24h: 2400 }, "24 hour median"],
		[{ topOrder: 2000 }, "Top buy order"],
	] as const) {
		const html = renderWithSwitches(
			<MarketCard group={{ ...GROUP, ...patch }} />,
			null
		);
		expect(html).toContain(line);
		expect(html.indexOf(line)).toBeLessThan(html.indexOf("mt-auto"));
	}
});

test("a long price gets smaller, so that it is whole on the narrowest card", () => {
	// Measured in the browser at 24px: the digits alone, then 1.25em of coin.
	for (const [price, px] of [
		["$1.00", 72.8],
		["$130.00", 106.2],
		["$1,000.00", 128.8],
		["For items", 141.2],
	] as const) {
		expect(lineEm(price, false)).toBeGreaterThanOrEqual(px / 24);
		expect(lineEm(price, true)).toBeCloseTo(lineEm(price, false) + 1.25, 1);
	}
	// 112px is the room in a card of the grid at 320px. A phone's browser can
	// round every character up to a whole pixel: the price has to fit then too.
	for (const price of ["$1.00", "$99.99", "$130.00", "$9,999.99"]) {
		const size = Math.min(24, 112 / lineEm(price, true));
		const digits = price.replace(MARKS, "").length;
		const marks = price.length - digits;
		const width =
			digits * Math.ceil(0.704 * size) + marks * Math.ceil(0.246 * size);
		expect(width + 1.25 * size).toBeLessThanOrEqual(112);
	}
	expect(112 / lineEm("$1.00", true)).toBeGreaterThan(24);
	const html = renderWithSwitches(<MarketCard group={GROUP} />, null);
	expect(html).toContain(`--line-em:${lineEm("$25.00", true)}`);
});
