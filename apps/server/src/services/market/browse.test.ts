// The pure rules of the Marketplace list: filters, sorts, facets, the card
// numbers from sales, "most traded" and what a listed copy carries. No
// database: the HTTP behaviour is in routes/market/browse.routes.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	BROWSE_PAGE_SIZE,
	BROWSE_SORTS,
	BROWSE_SPARK_DAYS,
	PULSE_SHELF_LIMIT,
	PULSE_TICKER_LIMIT,
} from "@hype/contracts/market-browse-limits";
import type { BrowseFilters, BrowseViewer } from "./browse";
import { facetsOf, filterEntries, saleStatsOf, sortEntries } from "./browse";
import type { BrowseEntry } from "./browse-index";
import { listingAttributes } from "./listing-attributes";
import { DAY_MS, HOUR_MS, startOfUtcDay } from "./price-math";
import { mostTraded } from "./pulse";

let n = 0;
function entry(
	name: string,
	over: Partial<Omit<BrowseEntry, "item">> & {
		quality?: string;
		type?: string;
	} = {}
): BrowseEntry {
	n += 1;
	const { quality = "Common", type = "Trail", ...rest } = over;
	return {
		count: 1,
		forItemsCount: 0,
		item: {
			description: "",
			id: n.toString(16).padStart(24, "0"),
			image: "",
			legacyId: null,
			name,
			price: 1000,
			quality,
			type,
		},
		listedAt: n,
		minPrice: 100,
		...rest,
	};
}

const NONE: BrowseFilters = {
	afford: false,
	items: undefined,
	maxPrice: undefined,
	minPrice: undefined,
	mode: "any",
	q: undefined,
	quality: undefined,
	tradable: false,
	type: undefined,
};
const namesOf = (entries: BrowseEntry[]) => entries.map((e) => e.item.name);

describe("filterEntries", () => {
	const hat = entry("Hat", { minPrice: 500, quality: "Rare", type: "Weapon" });
	const dye = entry("Dye", { minPrice: 50, type: "Chat Dye" });
	const swap = entry("Swap", { count: 2, forItemsCount: 2, minPrice: null });
	const mixed = entry("Mixed", { count: 3, forItemsCount: 1, minPrice: 900 });
	const all = [hat, dye, swap, mixed];

	test("no filter keeps everything", () => {
		expect(filterEntries(all, NONE, null)).toEqual(all);
	});

	test("type and quality ignore case; search reads quality and name", () => {
		expect(
			namesOf(filterEntries(all, { ...NONE, type: "weapon" }, null))
		).toEqual(["Hat"]);
		expect(
			namesOf(filterEntries(all, { ...NONE, quality: "RARE" }, null))
		).toEqual(["Hat"]);
		expect(namesOf(filterEntries(all, { ...NONE, q: "rare h" }, null))).toEqual(
			["Hat"]
		);
		expect(filterEntries(all, { ...NONE, q: "  " }, null)).toHaveLength(4);
	});

	test("a price bound is inclusive and drops items without a credit price", () => {
		expect(
			namesOf(
				filterEntries(all, { ...NONE, maxPrice: 500, minPrice: 50 }, null)
			)
		).toEqual(["Hat", "Dye"]);
		expect(
			namesOf(filterEntries(all, { ...NONE, minPrice: 501 }, null))
		).toEqual(["Mixed"]);
		expect(namesOf(filterEntries(all, { ...NONE, minPrice: 0 }, null))).toEqual(
			["Hat", "Dye", "Mixed"]
		);
	});

	test("mode: credits needs a credit listing, items a listing that asks for items", () => {
		expect(
			namesOf(filterEntries(all, { ...NONE, mode: "credits" }, null))
		).toEqual(["Hat", "Dye", "Mixed"]);
		expect(
			namesOf(filterEntries(all, { ...NONE, mode: "items" }, null))
		).toEqual(["Swap", "Mixed"]);
	});

	test("items keeps only the named catalogue items, any case", () => {
		const items = `${dye.item.id.toUpperCase()},${swap.item.id}`;
		expect(namesOf(filterEntries(all, { ...NONE, items }, null))).toEqual([
			"Dye",
			"Swap",
		]);
		expect(
			filterEntries(all, { ...NONE, items: "f".repeat(24) }, null)
		).toEqual([]);
	});

	test("afford compares the lowest price with the viewer's credits", () => {
		const viewer: BrowseViewer = { credits: 500, tradable: null };
		const filters = { ...NONE, afford: true };
		expect(namesOf(filterEntries(all, filters, viewer))).toEqual([
			"Hat",
			"Dye",
		]);
		expect(
			filterEntries(all, filters, { credits: 49, tradable: null })
		).toEqual([]);
		// Asked without a viewer (the route answers 401 first): nothing leaks.
		expect(filterEntries(all, filters, null)).toEqual([]);
	});

	test("tradable keeps only the items in the viewer's set", () => {
		const filters = { ...NONE, tradable: true };
		const viewer: BrowseViewer = {
			credits: 0,
			tradable: new Set([swap.item.id]),
		};
		expect(namesOf(filterEntries(all, filters, viewer))).toEqual(["Swap"]);
		expect(filterEntries(all, filters, { credits: 0, tradable: null })).toEqual(
			[]
		);
		expect(filterEntries(all, filters, null)).toEqual([]);
	});
});

describe("sortEntries", () => {
	const a = entry("Anvil", { count: 1, listedAt: 30, minPrice: 300 });
	const b = entry("bolt", { count: 5, listedAt: 10, minPrice: 100 });
	const c = entry("Crate", { count: 5, listedAt: 20, minPrice: null });
	const d = entry("Dart", { count: 2, listedAt: 20, minPrice: 300 });
	const all = [d, c, b, a];

	test("recent: newest listing first, the id breaks a tie", () => {
		expect(namesOf(sortEntries(all, "recent"))).toEqual([
			"Anvil",
			"Crate",
			"Dart",
			"bolt",
		]);
	});

	test("price: no credit price is last in both directions", () => {
		expect(namesOf(sortEntries(all, "price_asc"))).toEqual([
			"bolt",
			"Anvil",
			"Dart",
			"Crate",
		]);
		expect(namesOf(sortEntries(all, "price_desc"))).toEqual([
			"Anvil",
			"Dart",
			"bolt",
			"Crate",
		]);
	});

	test("count: most for sale first, then by name; name ignores case", () => {
		expect(namesOf(sortEntries(all, "count"))).toEqual([
			"bolt",
			"Crate",
			"Dart",
			"Anvil",
		]);
		expect(namesOf(sortEntries(all, "name"))).toEqual([
			"Anvil",
			"bolt",
			"Crate",
			"Dart",
		]);
	});

	test("does not change its input", () => {
		const before = namesOf(all);
		sortEntries(all, "name");
		expect(namesOf(all)).toEqual(before);
	});
});

describe("facetsOf", () => {
	test("types by name, qualities from Common up, unknown qualities last", () => {
		const facets = facetsOf([
			entry("x", { quality: "Titanium", type: "Trail" }),
			entry("y", { quality: "Common", type: "Chat Dye" }),
			entry("z", { quality: "Common", type: "Trail" }),
			entry("w", { quality: "Homemade", type: "Trail" }),
		]);
		expect(facets.types).toEqual([
			{ count: 1, value: "Chat Dye" },
			{ count: 3, value: "Trail" },
		]);
		expect(facets.qualities).toEqual([
			{ count: 2, value: "Common" },
			{ count: 1, value: "Titanium" },
			{ count: 1, value: "Homemade" },
		]);
	});

	test("an empty market has no facets", () => {
		expect(facetsOf([])).toEqual({ qualities: [], types: [] });
	});
});

describe("saleStatsOf", () => {
	// Noon UTC, so "an hour ago" and "now" are the same UTC day.
	const now = startOfUtcDay(Date.UTC(2026, 10, 30)) + 12 * HOUR_MS;

	test("no sales: no median, no line", () => {
		expect(saleStatsOf([], now)).toEqual({
			median24h: null,
			spark: [],
			volume24h: 0,
		});
	});

	test("the last 24 hours and one median per UTC day, oldest first", () => {
		const stats = saleStatsOf(
			[
				{ at: now - HOUR_MS, price: 400 },
				{ at: now - 2 * HOUR_MS, price: 600 },
				{ at: now - 13 * HOUR_MS, price: 1000 },
				{ at: now - 3 * DAY_MS, price: 200 },
			],
			now
		);
		// Three sales within 24 hours: 400, 600 and 1000 (yesterday evening).
		expect(stats.volume24h).toBe(3);
		expect(stats.median24h).toBe(600);
		// Three days ago, yesterday, today (median of 400 and 600).
		expect(stats.spark).toEqual([200, 1000, 500]);
	});

	test("a sale exactly 24 hours old is not in the window", () => {
		const stats = saleStatsOf([{ at: now - DAY_MS, price: 700 }], now);
		expect(stats.volume24h).toBe(0);
		expect(stats.median24h).toBeNull();
		expect(stats.spark).toEqual([700]);
	});
});

describe("mostTraded", () => {
	test("counts credit sales per item, most sold first, median as tie-breaker", () => {
		const sales = [
			{ itemId: "a", price: 100 },
			{ itemId: "a", price: 300 },
			{ itemId: "b", price: 900 },
			{ itemId: "b", price: 700 },
			{ itemId: "c", price: 50 },
			// An item trade: no price, not a sale price.
			{ itemId: "c", price: 0 },
			{ itemId: "d", price: 0 },
		];
		expect(mostTraded(sales, 10)).toEqual([
			{ itemId: "b", median24h: 800, volume24h: 2 },
			{ itemId: "a", median24h: 200, volume24h: 2 },
			{ itemId: "c", median24h: 50, volume24h: 1 },
		]);
		expect(mostTraded(sales, 1)).toHaveLength(1);
		expect(mostTraded([], 5)).toEqual([]);
	});
});

describe("the player docs quote the list's numbers", () => {
	const docs = readFileSync(
		join(
			import.meta.dir,
			"../../../../fumadocs/content/docs/economy/market.mdx"
		),
		"utf8"
	);

	test("tape, shelves, page size and the days of the price line", () => {
		expect(docs).toContain(`shows the **${PULSE_TICKER_LIMIT}** newest sales`);
		expect(docs).toContain(
			`A shelf shows up to **${PULSE_SHELF_LIMIT}** items`
		);
		expect(docs).toContain(`**${BROWSE_PAGE_SIZE}** per page`);
		expect(docs).toContain(`the last **${BROWSE_SPARK_DAYS} days**`);
	});

	test("every sort the route takes is named", () => {
		expect(BROWSE_SORTS).toHaveLength(5);
		for (const name of [
			"Recently listed",
			"Price low to high",
			"Price high to low",
			"Most for",
			"Name",
		]) {
			expect(docs).toContain(`**${name}`);
		}
	});
});

describe("listingAttributes", () => {
	test("a plain copy is one item without a copy number", () => {
		for (const snapshot of [null, undefined, {}, "x", 5, { quantity: 1 }]) {
			expect(listingAttributes(snapshot)).toEqual({
				quantity: 1,
				serial: null,
			});
		}
	});

	test("a stack and the copy number from the old site", () => {
		expect(listingAttributes({ legacyId: 48_213, quantity: 3 })).toEqual({
			quantity: 3,
			serial: "48213",
		});
		expect(listingAttributes({ legacyId: " A-7 " }).serial).toBe("A-7");
	});

	test("broken values fall back; the seller's private fields never show", () => {
		expect(
			listingAttributes({
				favourite: true,
				legacyId: {},
				loadoutSlot: 4,
				paidPrice: 999,
				quantity: -2,
			})
		).toEqual({ quantity: 1, serial: null });
		expect(listingAttributes({ quantity: 2.5 }).quantity).toBe(1);
		expect(listingAttributes({ quantity: 1e9 }).quantity).toBe(1);
		expect(listingAttributes({ legacyId: "  " }).serial).toBeNull();
	});
});
