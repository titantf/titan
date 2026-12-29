/// <reference types="bun" />
// The wishlist in a collection book (#4987): what counts as missing, what the
// buttons say, and in which order a friend's empty places come.
import { describe, expect, test } from "bun:test";

import type { CollectionItem } from "@/components/inventory/types";

import {
	addedLine,
	type BookGap,
	type BookWishes,
	fitLine,
	gapWords,
	isMissing,
	notWished,
	sectionGaps,
	tileLine,
} from "./book-wishes";

const item = (
	itemId: string,
	over: Partial<CollectionItem> = {}
): CollectionItem => ({
	available: false,
	image: "",
	itemId,
	name: itemId,
	owned: false,
	quality: "Rare",
	...over,
});
const MINE = { canGive: true, canTrade: true, copyId: "c", spare: 2 };
const SHOP = {
	currency: "credits",
	price: 100,
	sale: 0,
	salePrice: 100,
} as const;
const gap = (itemId: string, over: Partial<BookGap>): [string, BookGap] => [
	itemId,
	{ itemId, mine: null, shop: null, ...over },
];

describe("your own book", () => {
	const had = item("had", { ownership: { broken: 0, now: 0, total: 3 } });
	const items = [
		item("slotted", { owned: true }),
		item("backpack", { available: true }),
		item("held", { ownership: { broken: 0, now: 1, total: 1 } }),
		had,
		item("never"),
	];
	const own = (ids: string[]): BookWishes => ({
		ids: new Set(ids),
		kind: "own",
		left: 10,
	});

	test("missing is neither in the book nor in the inventory", () => {
		expect(items.filter(isMissing).map((one) => one.itemId)).toEqual([
			"had",
			"never",
		]);
		expect(notWished(items, new Set(["never", "slotted"]))).toBe(1);
	});

	test("the line under a tile", () => {
		const line = (one: CollectionItem, ids: string[]) =>
			tileLine(one, own(ids))?.text;
		expect(line(item("never"), [])).toBe("Missing");
		expect(line(item("never"), ["never"])).toBe("On your wishlist");
		expect(line(had, [])).toBeUndefined();
		expect(line(item("a", { owned: true }), ["a"])).toBeUndefined();
		expect(tileLine(item("never"), null)).toBeNull();
	});

	test("says how many fit when the list is nearly full", () => {
		expect(fitLine(3, 3)).toBeNull();
		expect(fitLine(12, 4)).toBe("The first 4 fit on your wishlist.");
		expect(fitLine(1, 0)).toBe(
			"Your wishlist is full. 1 missing item of this section is not on it."
		);
		expect(addedLine(1)).toBe("Added 1 item to your wishlist.");
	});
});

describe("a friend's book", () => {
	const items = [item("sold"), item("spare"), item("rare"), item("got")];
	const gaps = new Map([
		gap("sold", { shop: SHOP }),
		gap("spare", { mine: MINE, shop: SHOP }),
	]);

	test("what you have a spare of comes before what the shop sells", () => {
		const options = sectionGaps(items, gaps);
		expect(options.map((one) => one.item.id)).toEqual(["spare", "sold"]);
		expect(gapWords(options)).toEqual({
			line: "1 with your spare",
			title: "You can fill 2 gaps",
		});
		expect(gapWords(options.slice(1))).toEqual({
			line: "All from the shop",
			title: "You can fill 1 gap",
		});
	});

	test("one that is sold out is no gap you can fill", () => {
		const saleRules = {
			endsAt: null,
			left: 0,
			limit: 50,
			plusOnly: false,
			startsAt: null,
		};
		const soldOut = new Map([gap("sold", { shop: { ...SHOP, saleRules } })]);
		expect(sectionGaps(items, soldOut)).toEqual([]);
		const wishes: BookWishes = {
			gaps: soldOut,
			kind: "friend",
			onAct: () => undefined,
		};
		expect(tileLine(item("sold"), wishes)).toBeNull();
	});

	test("marks the tiles", () => {
		const wishes: BookWishes = {
			gaps,
			kind: "friend",
			onAct: () => undefined,
		};
		expect(tileLine(item("spare"), wishes)).toEqual({
			good: true,
			text: "You have 2",
		});
		expect(tileLine(item("sold"), wishes)?.text).toBe("In the shop");
		expect(tileLine(item("rare"), wishes)).toBeNull();
		expect(tileLine(item("spare", { owned: true }), wishes)).toBeNull();
	});
});
