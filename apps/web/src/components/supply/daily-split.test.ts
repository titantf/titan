/// <reference types="bun" />
import { describe, expect, test } from "bun:test";
import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";

import { splitDaily } from "./daily-split";

const NEXT = "2026-12-20T00:00:00.000Z";

function offer(
	id: string,
	rotation: SupplyOffer["rotation"],
	state: SupplyOffer["state"] = "live"
): SupplyOffer {
	return {
		bought: 0,
		compareAtPrice: null,
		currency: "credits",
		deliveryHours: 0,
		endsAt: NEXT,
		exclusive: rotation === "drop",
		id,
		items: [],
		limitPeriod: "offer",
		perPlayerLimit: 1,
		pitch: "",
		price: 500,
		rotation,
		soldOutAt: null,
		sort: 0,
		startsAt: "2026-12-19T00:00:00.000Z",
		state,
		stock: { remaining: 5, total: 5 },
		title: id,
	};
}

const on: SupplyPage["rotation"] = { deals: false, drop: true, nextAt: NEXT };
const ids = (offers: SupplyOffer[] | undefined) =>
	(offers ?? []).map((o) => o.id);

describe("splitDaily", () => {
	test("drop picks go to their shelf, the rest stays below", () => {
		const split = splitDaily({
			offers: [
				offer("staff", null),
				offer("d1", "drop"),
				offer("s1", "deal"),
				offer("d2", "drop"),
			],
			rotation: on,
		});
		expect(ids(split.drop?.current)).toEqual(["d1", "d2"]);
		// A deal from before the shop had the daily deals.
		expect(ids(split.rest)).toEqual(["staff", "s1"]);
	});

	test("a shelf with no picks is not shown", () => {
		const split = splitDaily({
			offers: [offer("s1", "deal"), offer("staff", null)],
			rotation: on,
		});
		expect(split.drop).toBeNull();
	});

	test("a shelf that is off is not shown and its picks fall to the rest", () => {
		const split = splitDaily({
			offers: [offer("d1", "drop"), offer("s1", "deal")],
			rotation: { deals: false, drop: false, nextAt: NEXT },
		});
		expect(split.drop).toBeNull();
		expect(ids(split.rest)).toEqual(["d1", "s1"]);
	});

	test("no rotation at all: no daily shelves, every offer below", () => {
		const split = splitDaily({
			offers: [offer("d1", "drop"), offer("s1", "deal"), offer("x", null)],
			rotation: null,
		});
		expect(split.drop).toBeNull();
		expect(ids(split.rest)).toEqual(["d1", "s1", "x"]);
	});

	test("on sale first, then sold out; ended picks apart", () => {
		const split = splitDaily({
			offers: [
				offer("old", "drop", "ended"),
				offer("gone", "drop", "sold_out"),
				offer("a", "drop"),
				offer("b", "drop"),
			],
			rotation: on,
		});
		expect(ids(split.drop?.current)).toEqual(["a", "b", "gone"]);
		expect(ids(split.drop?.ended)).toEqual(["old"]);
	});

	test("only ended picks still show the shelf, with nothing current", () => {
		const split = splitDaily({
			offers: [offer("old", "drop", "ended")],
			rotation: on,
		});
		expect(split.drop?.current).toEqual([]);
		expect(ids(split.drop?.ended)).toEqual(["old"]);
	});
});
