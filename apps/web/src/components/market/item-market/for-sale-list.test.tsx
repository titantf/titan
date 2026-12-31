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

const STOPPED = "This item can't be traded any more.";
const LISTING: Listing = {
	createdAt: "2026-12-01T00:00:00.000Z",
	forItems: false,
	id: "6b17c15cc0fdef37b62cd290",
	item: ITEM,
	legacyId: null,
	price: 500,
	seller: {
		avatar: "",
		legacyId: null,
		name: "Seller",
		nameColor: "",
		steamId: "76561198000000001",
		userId: "6b17c15cc0fdef37b62cd291",
	},
	stopped: STOPPED,
	viewerCanFulfil: false,
	wants: [],
};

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

describe("an item that was switched off since (#2019)", () => {
	const line = "This item can&#x27;t be traded any more.";

	test("the panel says why and no row has a button", () => {
		const panel = (stopped?: string) =>
			renderWithSwitches(
				<ForSaleList
					count="1"
					item={ITEM}
					listings={{ data: [LISTING], error: null, retry: noop }}
					onBuy={noop}
					pending={false}
					stopped={stopped}
					viewer={null}
				/>,
				null
			);
		expect(panel()).toContain("Sign in to buy");
		const html = panel(STOPPED);
		expect(html).toContain(line);
		expect(html).toContain("Seller");
		expect(html).not.toContain("Sign in to buy");
		expect(html).not.toContain("Buy");
	});

	test("the hero says why and counts no listings", () => {
		const html = renderWithSwitches(
			<ItemHero
				cheapest={undefined}
				count="2"
				item={ITEM}
				onBuy={noop}
				pending={false}
				stopped={STOPPED}
				viewer={null}
			/>,
			null
		);
		expect(html).toContain("Not for sale any more");
		expect(html).toContain(line);
		expect(html).not.toContain("listed");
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
