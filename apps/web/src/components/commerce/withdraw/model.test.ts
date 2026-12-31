/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type {
	ExchangeOrderItem,
	ItemOrderStep,
	WithdrawItem,
	WithdrawStock,
} from "@hype/contracts/item-withdrawals";

import type { ExchangeOrder } from "../types";
import {
	addOne,
	dropItem,
	goneCount,
	groupItems,
	linesRefined,
	linesTotal,
	openMetalOrders,
	parsePicks,
	pickCount,
	pickLines,
	picksKey,
	removeOne,
	requirementsTitle,
	setCount,
	shownItemOrders,
	tapItem,
	trimPicks,
	type WithdrawFacts,
	withdrawBlock,
	withdrawPickerItem,
} from "./model";

const NOW = Date.parse("2026-12-23T12:00:00Z");

const item = (
	key: string,
	fields: Partial<WithdrawItem> = {}
): WithdrawItem => ({
	available: 3,
	classes: [],
	gems: 1000,
	iconUrl: "",
	key,
	kind: "cosmetic",
	name: `Item ${key}`,
	scrap: 9,
	spec: { defindex: 1, quality: "unique" },
	...fields,
});

const HAT = item("hat");
const KEY = item("key", {
	available: 1,
	gems: 42_000,
	kind: "key",
	scrap: 378,
});

const stock = (fields: Partial<WithdrawStock> = {}): WithdrawStock => ({
	delivery: "open",
	items: [HAT, KEY],
	maxRefined: 100,
	readable: true,
	...fields,
});

const facts = (fields: Partial<WithdrawFacts> = {}): WithdrawFacts => ({
	dailyRoom: 50,
	gems: 100_000,
	hasTradeUrl: true,
	picks: { hat: 2 },
	requirements: [{ have: 20, key: "level", need: 10, state: "met" }],
	stock: stock(),
	...fields,
});

const order = (
	id: string,
	step: ItemOrderStep | null,
	date = "2026-12-23T10:00:00Z"
): ExchangeOrder => ({
	amount: 9,
	date,
	delivery: step ? { offerId: null, reason: null, step } : null,
	gemsSpent: 1000,
	id,
	invoice: null,
	items: [],
	priceCents: 0,
	status: "pending",
	txHash: "",
	type: "Withdraw Gems",
});

describe("picks", () => {
	test("stop at the free copies and at the most one order may hold", () => {
		expect(addOne({}, KEY)).toEqual({ key: 1 });
		expect(addOne({ key: 1 }, KEY)).toEqual({ key: 1 });
		const many = item("many", { available: 80 });
		expect(addOne({ many: 49 }, many)).toEqual({ many: 50 });
		expect(addOne({ many: 50 }, many)).toEqual({ many: 50 });
		expect(addOne({ many: 50 }, HAT)).toEqual({ many: 50 });
	});

	test("a typed count stops at the same limits", () => {
		const many = item("many", { available: 80 });
		expect(setCount({ hat: 1 }, HAT, 9)).toEqual({ hat: 3 });
		expect(setCount({ hat: 2, many: 1 }, many, 60)).toEqual({
			hat: 2,
			many: 48,
		});
		expect(setCount({ hat: 2, key: 1 }, HAT, 0)).toEqual({ key: 1 });
	});

	test("a tap adds one, and takes a lone copy off again", () => {
		expect(tapItem({ hat: 1 }, HAT)).toEqual({ hat: 2 });
		expect(tapItem({ hat: 3 }, HAT)).toEqual({ hat: 3 });
		expect(tapItem({}, KEY)).toEqual({ key: 1 });
		expect(tapItem({ key: 1 }, KEY)).toEqual({});
	});

	test("the last copy takes the item off the list", () => {
		expect(removeOne({ hat: 2 }, "hat")).toEqual({ hat: 1 });
		expect(removeOne({ hat: 1, key: 1 }, "hat")).toEqual({ key: 1 });
		expect(removeOne({ hat: 1 }, "gone")).toEqual({ hat: 1 });
		expect(dropItem({ hat: 3, key: 1 }, "hat")).toEqual({ key: 1 });
	});

	test("cost their gems and refined", () => {
		const lines = pickLines({ gone: 1, hat: 2, key: 1 }, [HAT, KEY]);
		expect(lines.map((line) => line.count)).toEqual([2, 1]);
		expect(linesTotal(lines)).toBe(44_000);
		expect(linesRefined(lines)).toBe(44);
	});

	test("that are no longer free are counted and cut away", () => {
		const picks = { gone: 2, hat: 5, key: 1 };
		expect(goneCount(picks, [HAT, KEY])).toBe(4);
		expect(trimPicks(picks, [HAT, KEY])).toEqual({ hat: 3, key: 1 });
	});

	test("are kept for each player", () => {
		expect(picksKey("a")).not.toBe(picksKey("b"));
	});

	test("from the browser's storage are checked", () => {
		expect(parsePicks(null)).toEqual({});
		expect(parsePicks("not json")).toEqual({});
		expect(parsePicks("[1]")).toEqual({});
		expect(parsePicks('{"a":2,"b":-1,"c":"x","d":1.5,"e":999}')).toEqual({
			a: 2,
		});
		expect(pickCount({ a: 2, b: 3 })).toBe(5);
	});
});

describe("withdrawBlock", () => {
	test("nothing stops an order the player can afford and may place", () => {
		expect(withdrawBlock(facts())).toBeNull();
	});

	test("withdrawals that are not open come first and offer nothing to press", () => {
		const closed = withdrawBlock(
			facts({ hasTradeUrl: false, stock: stock({ delivery: "off" }) })
		);
		expect(closed?.title).toBe("Withdrawals open later");
		expect(closed?.fix).toBeUndefined();
		expect(
			withdrawBlock(facts({ stock: stock({ delivery: "offline" }) }))?.title
		).toBe("Titan Bot is offline");
		expect(
			withdrawBlock(facts({ stock: stock({ items: [], readable: false }) }))
				?.title
		).toBe("The items can't be read");
	});

	test("the requirements say what is needed until withdrawals open", () => {
		expect(requirementsTitle(true, "off")).toBe(
			"What you need once withdrawals open"
		);
		expect(requirementsTitle(true, undefined)).toBe(
			"What you need to withdraw"
		);
		expect(requirementsTitle(false, "open")).toBe("What you need to withdraw");
		expect(requirementsTitle(true, "open")).toBe("You can withdraw");
	});

	test("names the trade URL and the requirements that are missing", () => {
		expect(withdrawBlock(facts({ hasTradeUrl: false }))?.fix).toBe("tradeUrl");
		expect(
			withdrawBlock(
				facts({
					requirements: [{ have: 4, key: "level", need: 10, state: "missing" }],
				})
			)?.detail
		).toBe("Still open: Level 10.");
	});

	test("names picks that are gone, too much refined, and missing gems", () => {
		expect(withdrawBlock(facts({ picks: { key: 2 } }))).toMatchObject({
			fix: "trim",
			title: "1 pick no longer in stock",
		});
		expect(
			withdrawBlock(
				facts({ picks: { key: 1 }, stock: stock({ maxRefined: 40 }) })
			)?.title
		).toBe("Too much for one withdrawal");
		expect(
			withdrawBlock(facts({ dailyRoom: 10.5, picks: { key: 1 } }))?.detail
		).toBe(
			"You can still withdraw 10.5 refined today. These items are worth 42 refined."
		);
		expect(withdrawBlock(facts({ gems: 1500 }))?.detail).toBe(
			"You can withdraw 1,500 gems and need 500 gems more."
		);
	});

	test("an order that is worth exactly the daily limit goes through", () => {
		const third = item("third", { available: 9, scrap: 1.1 });
		expect(
			withdrawBlock(
				facts({
					dailyRoom: 1.1,
					picks: { third: 9 },
					stock: stock({ items: [third] }),
				})
			)
		).toBeNull();
	});
});

const copyOf = (name: string, quality = 6): ExchangeOrderItem => ({
	assetId: name,
	classes: [],
	gems: 10,
	iconUrl: "",
	name,
	quality,
});

describe("placed orders", () => {
	test("every open one and the newest closed one of the last day", () => {
		const orders = [
			order("metal", null),
			order("held", "held"),
			order("done", "accepted"),
			order("older", "returned"),
			order("sent", "sent"),
		];
		expect(shownItemOrders(orders, NOW).map((o) => o.id)).toEqual([
			"held",
			"sent",
			"done",
		]);
		expect(
			shownItemOrders([order("old", "accepted", "2026-12-20T10:00:00Z")], NOW)
		).toEqual([]);
	});

	test("an order that waited for days shows for a day after it ended", () => {
		const waited: ExchangeOrder = {
			...order("waited", "returned", "2026-12-20T10:00:00Z"),
			handledAt: "2026-12-23T11:00:00Z",
		};
		const ids = (orders: ExchangeOrder[], now = NOW) =>
			shownItemOrders(orders, now).map((o) => o.id);
		expect(ids([waited])).toEqual(["waited"]);
		// Ordered later, but closed earlier.
		const earlier: ExchangeOrder = {
			...order("earlier", "accepted", "2026-12-22T10:00:00Z"),
			handledAt: "2026-12-23T09:00:00Z",
		};
		expect(ids([earlier, waited])).toEqual(["waited"]);
		expect(ids([waited], NOW + 24 * 3_600_000)).toEqual([]);
	});

	test("metal that staff still have to send stays in sight", () => {
		const metal = order("metal", null);
		const orders: ExchangeOrder[] = [
			metal,
			{ ...order("held", "held"), items: [copyOf("Hat")] },
			{ ...metal, id: "done", status: "delivered" },
			{ ...metal, id: "bought", type: "Buy Refined" },
		];
		expect(openMetalOrders(orders).map((o) => o.id)).toEqual(["metal"]);
	});

	test("equal copies are one group", () => {
		expect(
			groupItems([copyOf("Hat"), copyOf("Gun", 11), copyOf("Hat")]).map((g) => [
				g.name,
				g.count,
				g.quality,
			])
		).toEqual([
			["Hat", 2, "unique"],
			["Gun", 1, "strange"],
		]);
	});
});

test("an item in stock as the shared picker shows it", () => {
	expect(
		withdrawPickerItem(item("s", { classes: ["scout"], kind: "weapon" }))
	).toMatchObject({
		classes: ["Scout"],
		count: 3,
		id: "s",
		quality: "Unique",
		type: "Weapon",
		valueCents: 1000,
	});
});
