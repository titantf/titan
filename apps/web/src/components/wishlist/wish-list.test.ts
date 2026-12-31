import { describe, expect, test } from "bun:test";

import {
	afterOffer,
	filterCounts,
	giveLine,
	inOrder,
	type PlayerWish,
	putBack,
	saleLabel,
	sendLast,
	underFilter,
} from "./wish-list";

const SHOP = {
	currency: "gems",
	price: 1200,
	sale: 0,
	salePrice: 1200,
} as const;
const SOLD_OUT = {
	...SHOP,
	saleRules: {
		endsAt: null,
		left: 0,
		limit: 50,
		plusOnly: false,
		startsAt: null,
	},
};
const MINE = { canGive: true, canTrade: true, copyId: "c", spare: 2 };

const wish = (id: string, fields: Partial<PlayerWish> = {}): PlayerWish => ({
	addedAt: "2026-12-29T00:00:00.000Z",
	fillsBook: false,
	howToGet: null,
	item: {
		effect: null,
		id,
		image: "",
		name: id,
		quality: "Epic",
		slug: id,
		type: "Trail",
	},
	mine: null,
	note: "",
	shop: null,
	...fields,
});

describe("the filters of a friend's wishlist", () => {
	const items = [
		wish("sword", { shop: SHOP }),
		wish("gargoyle", { mine: MINE, shop: SHOP }),
		wish("trail"),
	];

	test("a filter that would show nothing is left out", () => {
		expect(filterCounts(items)).toEqual([
			{ count: 3, filter: "all" },
			{ count: 1, filter: "spare" },
			{ count: 2, filter: "shop" },
		]);
	});

	test("an empty list still has All", () => {
		expect(filterCounts([])).toEqual([{ count: 0, filter: "all" }]);
	});

	test("the book filter shows what fills an empty place", () => {
		expect(underFilter(wish("hat", { fillsBook: true }), "book")).toBe(true);
		expect(underFilter(wish("hat"), "book")).toBe(false);
	});
});

describe("the line under a friend's name", () => {
	test("spare copies first, then what the shop sells besides", () => {
		expect(
			giveLine([
				wish("a", { mine: MINE, shop: SHOP }),
				wish("b", { shop: SHOP }),
				wish("c"),
			])
		).toEqual({
			rest: "and can gift 1 more",
			strong: "You have spares of 1 of these",
		});
	});

	test("without a spare copy it counts the list", () => {
		expect(giveLine([wish("a", { shop: SHOP }), wish("b")])).toEqual({
			rest: "2 items. You can gift 1 of these.",
			strong: "",
		});
		expect(giveLine([wish("a")])).toEqual({ rest: "1 item", strong: "" });
	});

	test("one that is sold out is no gift, one for Titan+ is", () => {
		const plus = {
			...SOLD_OUT,
			saleRules: { ...SOLD_OUT.saleRules, left: 3, plusOnly: true },
		};
		const items = [
			wish("gone", { shop: SOLD_OUT }),
			wish("plus", { shop: plus }),
		];
		expect(giveLine(items).rest).toBe("2 items. You can gift 1 of these.");
		expect(items.map((one) => underFilter(one, "shop"))).toEqual([false, true]);
	});
});

test("a new order keeps a row that came in meanwhile, at the end", () => {
	const rows = [wish("a"), wish("new"), wish("b")];
	expect(inOrder(rows, ["b", "a"]).map(({ item }) => item.id)).toEqual([
		"b",
		"a",
		"new",
	]);
});

describe("an item put back with Undo", () => {
	const before = ["a", "b", "c", "d"];

	test("goes back to its place", () => {
		expect(putBack(["a", "c", "d"], "b", before)).toEqual(before);
		expect(putBack(["b", "c", "d"], "a", before)).toEqual(before);
		expect(putBack(["a", "b", "c"], "d", before)).toEqual(before);
		expect(putBack([], "a", ["a"])).toEqual(["a"]);
	});

	test("keeps a move and a new item made since then", () => {
		expect(putBack(["d", "a", "c"], "b", before)).toEqual(["d", "a", "b", "c"]);
		expect(putBack(["new", "b", "c", "d"], "a", before)).toEqual([
			"new",
			...before,
		]);
	});

	test("twice changes nothing, and so does its neighbour coming back", () => {
		expect(putBack(before, "b", before)).toEqual(before);
		// "b" went first, then "c"; "c" comes back first.
		const one = putBack(["a", "d"], "c", ["a", "c", "d"]);
		expect(putBack(one, "b", before)).toEqual(before);
	});
});

test("of many orders in a row only the last one is sent", async () => {
	let latest = 0;
	const sent: number[] = [];
	const order = (n: number) => {
		latest = n;
		return sendLast(
			() => Promise.resolve(sent.push(n)),
			() => latest !== n,
			1
		);
	};
	await Promise.all([order(1), order(2), order(3)]);
	expect(sent).toEqual([3]);
	await order(4);
	expect(sent).toEqual([3, 4]);
});

test("a sent offer closes its own window, never another one", () => {
	const give = { kind: "give", wish: wish("a") };
	expect(afterOffer(give, "give", "a")).toBeNull();
	expect(afterOffer(null, "give", "a")).toBeNull();
	const other = { kind: "give", wish: wish("b") };
	expect(afterOffer(other, "give", "a")).toBe(other);
	const trade = { kind: "trade", wish: wish("a") };
	expect(afterOffer(trade, "give", "a")).toBe(trade);
});

test("the sale is a part of the price", () => {
	expect(saleLabel({ sale: 0.2 })).toBe("-20%");
	expect(saleLabel({ sale: 0 })).toBeNull();
	expect(saleLabel(null)).toBeNull();
});
