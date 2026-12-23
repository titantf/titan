// The median of backpack.tf listings, and which of them count (#1375).
import { describe, expect, test } from "bun:test";

import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";

import { priceOfListings, type WantedCopy } from "./listing-price";

const KEY_SCRAP = 504;
const STRANGE = 11;
const UNUSUAL = 5;
const BURNING_FLAMES = 13;

const launcher: ItemSpec = { defindex: 205, quality: "strange" };

const wanted = (
	spec: ItemSpec = launcher,
	more: Partial<WantedCopy> = {}
): WantedCopy => ({
	keyScrap: KEY_SCRAP,
	name: "Strange Rocket Launcher",
	spec,
	tool: false,
	...more,
});

interface Copy {
	attributes?: { defindex: number; float_value?: number; value?: unknown }[];
	details?: string;
	flag_cannot_craft?: boolean;
	keys?: number;
	quality?: number;
	usd?: number;
}

/** A listing asking for this much metal (in refined). */
const listing = (metal: number, copy: Copy = {}) => ({
	currencies: { keys: copy.keys, metal, usd: copy.usd },
	details: copy.details ?? "",
	intent: "sell",
	item: {
		attributes: copy.attributes,
		defindex: 205,
		flag_cannot_craft: copy.flag_cannot_craft,
		quality: copy.quality ?? STRANGE,
	},
	steamid: "76561197960265728",
});

/** Three plain copies at 2 refined: 18 scrap. */
const PLAIN = [listing(2), listing(2), listing(2)];

describe("the median", () => {
	test("is the middle of the prices, keys turned into metal", () => {
		expect(
			priceOfListings(
				[listing(0, { keys: 1 }), listing(50), listing(4, { keys: 1 })],
				wanted()
			)
		).toEqual({ listings: 3, scrap: KEY_SCRAP });
	});

	test("lies between the two middle prices of an even number", () => {
		expect(
			priceOfListings(
				[listing(1), listing(2), listing(3), listing(2)],
				wanted()
			)
		).toEqual({ listings: 4, scrap: 18 });
	});

	test("reads refined as traders write it, half a scrap included", () => {
		expect(
			priceOfListings([listing(0.05), listing(0.05), listing(0.05)], wanted())
		).toEqual({ listings: 3, scrap: 0.5 });
		expect(
			priceOfListings([listing(1.33), listing(1.33), listing(1.33)], wanted())
		).toEqual({ listings: 3, scrap: 12 });
	});

	test("needs three listings that say the same item", () => {
		expect(priceOfListings(PLAIN.slice(1), wanted())).toBeNull();
		expect(priceOfListings([], wanted())).toBeNull();
	});

	test("skips rows it cannot read and prices in dollars", () => {
		expect(
			priceOfListings(
				[...PLAIN, null, { nope: 1 }, listing(0, { usd: 4 })],
				wanted()
			)
		).toEqual({ listings: 3, scrap: 18 });
	});
});

describe("outliers", () => {
	test("a buy order 48 times the usual price does not count", () => {
		expect(
			priceOfListings([...PLAIN, listing(2.33), listing(96)], wanted())
		).toEqual({ listings: 4, scrap: 18 });
	});

	test("nor does one far below it", () => {
		expect(priceOfListings([...PLAIN, listing(0.11)], wanted())).toEqual({
			listings: 3,
			scrap: 18,
		});
	});

	test("prices that do not agree are no price", () => {
		expect(
			priceOfListings([listing(1), listing(20), listing(400)], wanted())
		).toBeNull();
	});
});

describe("other copies", () => {
	const others: Record<string, Copy> = {
		"a craft number": { attributes: [{ defindex: 229, value: 42 }] },
		"a killstreak": { attributes: [{ defindex: 2025, float_value: 3 }] },
		"a paint": { attributes: [{ defindex: 142, float_value: 1_315_860 }] },
		"a spell": { attributes: [{ defindex: 1009, value: 1 }] },
		"a strange part": { attributes: [{ defindex: 380, value: 10 }] },
		"a trader's word of a spell": { details: "Exorcism spell, add me!" },
		"another quality": { quality: 6 },
		"no crafting": { flag_cannot_craft: true },
		"the Australium look": { attributes: [{ defindex: 2027, value: 1 }] },
		"the Festivizer": { attributes: [{ defindex: 2053, value: 1 }] },
	};

	for (const [what, copy] of Object.entries(others)) {
		test(`one with ${what} is left out`, () => {
			expect(
				priceOfListings(
					[...PLAIN, listing(3, copy), listing(3, copy)],
					wanted()
				)
			).toEqual({ listings: 3, scrap: 18 });
		});
	}

	test("saying there is no paint or part keeps it plain", () => {
		const details = "Buying for 2 ref. No paint, no parts and no spells";
		expect(
			priceOfListings(
				PLAIN.map(() => listing(2, { details })),
				wanted()
			)
		).toEqual({ listings: 3, scrap: 18 });
	});
});

describe("the item's own look", () => {
	const flames = { attributes: [{ defindex: 134, float_value: 13 }] };
	const other = { attributes: [{ defindex: 134, float_value: 17 }] };

	test("an Unusual is priced by its effect", () => {
		const captain = wanted({
			defindex: 378,
			effect: BURNING_FLAMES,
			quality: "unusual",
		});
		const row = (keys: number, copy: Copy) =>
			listing(0, { ...copy, keys, quality: UNUSUAL });
		expect(
			priceOfListings(
				[row(90, flames), row(100, flames), row(110, flames), row(40, other)],
				captain
			)
		).toEqual({ listings: 3, scrap: 100 * KEY_SCRAP });
	});

	test("a killstreak weapon only by copies of the same tier", () => {
		const tier = (level: number) => ({
			attributes: [{ defindex: 2025, float_value: level }],
		});
		const special = listing(9, tier(2));
		expect(
			priceOfListings(
				[...PLAIN, special, special, special],
				wanted({ ...launcher, killstreak: 2 })
			)
		).toEqual({ listings: 3, scrap: 81 });
	});

	test("a paint can has its own paint", () => {
		const can = { attributes: [{ defindex: 142, value: 1 }], quality: 6 };
		expect(
			priceOfListings(
				[listing(5, can), listing(5, can), listing(5, can)],
				wanted(
					{ defindex: 5027, quality: "unique" },
					{ name: "Indubitably Green", tool: true }
				)
			)
		).toEqual({ listings: 3, scrap: 45 });
	});
});
