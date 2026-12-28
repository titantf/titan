// The ways of an item as plain data (#1622): their order, how a long list is
// cut, and what a list says about the item.
import { describe, expect, test } from "bun:test";

import {
	howToGetOf,
	makeWay,
	marketWay,
	sourcesOf,
	statusOf,
	tidyWays,
	WAYS_PER_SOURCE,
} from "./ways";

const shop = makeWay("shop", "Shop");
const wasTier = makeWay("battlePass", "Was tier 12 of the Old Battle Pass", {
	state: "past",
});
const market = marketWay("id", { lowest: 450, n: 2 });

describe("whether players can get an item", () => {
	test("one way that works now is enough", () => {
		expect(statusOf([wasTier, shop])).toBe("now");
	});

	test("only past ways: no longer obtainable, even while one is for sale", () => {
		expect(statusOf([wasTier])).toBe("gone");
		expect(statusOf(market ? [wasTier, market] : [])).toBe("gone");
	});

	test("the Marketplace alone is no source", () => {
		expect(statusOf([])).toBe("unknown");
		expect(statusOf(market ? [market] : [])).toBe("unknown");
	});
});

describe("tidyWays", () => {
	test("now, then past, then the rest, each way once", () => {
		const list = market ? [market, wasTier, shop, shop] : [];
		expect(tidyWays(list).map((way) => way.label)).toEqual([
			"Shop",
			"Was tier 12 of the Old Battle Pass",
			"Market",
		]);
	});

	test("counts the ways of one source it leaves out", () => {
		const many = Array.from({ length: WAYS_PER_SOURCE + 5 }, (_, i) =>
			makeWay("contract", `Contract ${i}`)
		);
		const tidy = tidyWays(many);
		expect(tidy).toHaveLength(WAYS_PER_SOURCE + 1);
		expect(tidy.at(-1)?.label).toBe("And 5 more (contracts)");
	});
});

test("the sources come in the filter's order", () => {
	expect(sourcesOf([wasTier, shop, shop])).toEqual(["shop", "battlePass"]);
});

test("the one line of the popover", () => {
	expect(howToGetOf([shop, wasTier])).toEqual({
		more: 0,
		status: "now",
		way: shop,
	});
	expect(howToGetOf([wasTier])).toEqual({
		more: 0,
		status: "gone",
		way: wasTier,
	});
	expect(howToGetOf([])).toEqual({ more: 0, status: "unknown", way: null });
});

test("the Marketplace tells its lowest price, and nothing when it is empty", () => {
	expect(market).toMatchObject({
		detail: "2 for sale",
		href: "/market/id",
		price: { amount: 450, currency: "credits" },
		state: "info",
	});
	expect(marketWay("id", { lowest: null, n: 0 })).toBeNull();
	expect(marketWay("id", undefined)).toBeNull();
});
