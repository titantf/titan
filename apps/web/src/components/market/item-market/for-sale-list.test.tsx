/// <reference types="bun" />
// The item page survives a failed listings read (9 Dec 2026: the API's
// listing routes answered 500 and the whole page fell to the error screen).
// The For sale panel shows its own error with Retry, the hero claims neither
// a price nor "not for sale", and a loaded empty page still says so.
import { describe, expect, test } from "bun:test";

import type { Listing, MarketItem } from "@/components/market/types";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { ForSaleList } from "./for-sale-list";
import { ItemHero } from "./item-hero";
import type { Block } from "./types";

const ITEM: MarketItem = {
	description: "",
	id: "6b17c15cc0fdef37b62cd289",
	image: "",
	legacyId: 7,
	name: "Beta Tag",
	price: 0,
	quality: "Epic",
	type: "Name Tag",
};

const noop = () => undefined;
const failed: Block<Listing[]> = {
	data: undefined,
	error: new Error("Internal Server Error"),
	retry: noop,
};
const loading: Block<Listing[]> = { data: undefined, error: null, retry: noop };
const empty: Block<Listing[]> = { data: [], error: null, retry: noop };

const list = (listings: Block<Listing[]>, count: string | null) =>
	renderWithSwitches(
		<ForSaleList
			count={count}
			item={ITEM}
			listings={listings}
			onBuy={noop}
			pending={false}
			viewer={null}
		/>,
		null
	);

const hero = (count: string | null) =>
	renderWithSwitches(
		<ItemHero
			cheapest={undefined}
			count={count}
			item={ITEM}
			onBuy={noop}
			pending={false}
			viewer={null}
		/>,
		null
	);

describe("For sale panel", () => {
	test("a failed read shows its own error with Retry", () => {
		const html = list(failed, null);
		expect(html).toContain("Couldn&#x27;t load the listings");
		expect(html).toContain("Internal Server Error");
		expect(html).toContain("Retry");
		expect(html).not.toContain("Nobody is selling");
		expect(html).not.toContain("listed");
	});

	test("the first page loading shows skeleton rows", () => {
		const html = list(loading, null);
		expect(html).toContain('aria-busy="true"');
		expect(html).not.toContain("Nobody is selling");
	});

	test("a loaded empty page says nobody sells it", () => {
		const html = list(empty, "0");
		expect(html).toContain("Nobody is selling this item right now.");
		expect(html).toContain("0 listed");
	});
});

describe("item hero", () => {
	test("unknown listings: no price and no 'not for sale'", () => {
		const html = hero(null);
		expect(html).not.toContain("Not for sale right now");
		expect(html).not.toContain("listed");
	});

	test("known and none: not for sale", () => {
		const html = hero("0");
		expect(html).toContain("Not for sale right now");
		expect(html).toContain("0 listed");
	});
});
