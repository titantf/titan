// What the sides of a titan trade post come to (#1375).
import { describe, expect, test } from "bun:test";

import { hasTotal, wantsTotal } from "./post-total";
import type { TradePostHasItem, TradePostWant } from "./types";

const owned = (cents: number | null, gone = false): TradePostHasItem => ({
	gone,
	inventoryItemId: "1",
	item: null,
	...(cents === null ? {} : { marketPrice: { cents, source: "sales" } }),
});

const wanted = (cents: number | null): TradePostWant => ({
	amount: null,
	item: null,
	kind: "item",
	...(cents === null ? {} : { marketPrice: { cents, source: "listing" } }),
});

describe("the Has total", () => {
	test("adds items and credits, and keeps gems apart", () => {
		expect(
			hasTotal({ credits: 50, gems: 300, items: [owned(100), owned(25)] })
		).toEqual({ cents: 175, gems: 300, unpriced: 0 });
	});

	test("counts items without a price and leaves gone ones out", () => {
		expect(
			hasTotal({
				credits: 0,
				gems: 0,
				items: [owned(100), owned(null), owned(900, true)],
			})
		).toEqual({ cents: 100, gems: 0, unpriced: 1 });
	});

	test("is nothing while no item has a price", () => {
		expect(
			hasTotal({ credits: 500, gems: 0, items: [owned(null)] })
		).toBeNull();
	});
});

describe("the Wants total", () => {
	test("adds the credits and gems asked for on top", () => {
		expect(
			wantsTotal([
				wanted(200),
				wanted(null),
				{ amount: 75, item: null, kind: "credits" },
				{ amount: 40, item: null, kind: "gems" },
				{ amount: null, item: null, kind: "offers" },
			])
		).toEqual({ cents: 275, gems: 40, unpriced: 1 });
	});
});
