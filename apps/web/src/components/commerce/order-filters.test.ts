import { describe, expect, test } from "bun:test";

import {
	choicesOf,
	filterOrders,
	hidesEveryOrder,
	matchesPlayer,
	showsOrderFilters,
} from "./order-filters";

const row = (
	id: string,
	date: string,
	type: string,
	status: string,
	name = "Scout Main",
	steamId = "76561197960287930"
) => ({ date, id, status, type, user: { name, steamId } });

const ROWS = [
	row("a", "2026-12-03T10:00:00Z", "Withdraw Gems", "pending"),
	row("b", "2026-12-01T10:00:00Z", "Buy Keys", "failed", "Heavy Weapons Guy"),
	row(
		"c",
		"2026-12-02T10:00:00Z",
		"Buy Refined",
		"pending",
		"Medic",
		"76561198000000001"
	),
];

const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
const ALL = { q: "", sort: "queue", status: "all", type: "all" } as const;

describe("filterOrders", () => {
	test("keeps the server order by default and sorts by date when asked", () => {
		expect(ids(filterOrders(ROWS, ALL))).toEqual(["a", "b", "c"]);
		expect(ids(filterOrders(ROWS, { ...ALL, sort: "oldest" }))).toEqual([
			"b",
			"c",
			"a",
		]);
		expect(ids(filterOrders(ROWS, { ...ALL, sort: "newest" }))).toEqual([
			"a",
			"c",
			"b",
		]);
	});

	test("filters by type, status and player together", () => {
		expect(ids(filterOrders(ROWS, { ...ALL, type: "Buy Keys" }))).toEqual([
			"b",
		]);
		expect(ids(filterOrders(ROWS, { ...ALL, status: "pending" }))).toEqual([
			"a",
			"c",
		]);
		expect(
			ids(filterOrders(ROWS, { ...ALL, q: "medic", status: "failed" }))
		).toEqual([]);
	});

	test("does not change the rows it was given", () => {
		const copy = [...ROWS];
		filterOrders(ROWS, { ...ALL, sort: "oldest" });
		expect(ROWS).toEqual(copy);
	});
});

describe("filters that hide orders", () => {
	const failed = { ...ALL, status: "failed" };
	test("only when there are orders and none passes", () => {
		expect(hidesEveryOrder(ROWS.slice(0, 1), failed)).toBe(true);
		expect(hidesEveryOrder(ROWS, failed)).toBe(false);
		expect(hidesEveryOrder([], failed)).toBe(false);
		expect(hidesEveryOrder(undefined, failed)).toBe(false);
	});

	test("one order shows the filters only while one is on", () => {
		expect(showsOrderFilters(2, ALL)).toBe(true);
		expect(showsOrderFilters(1, ALL)).toBe(false);
		expect(showsOrderFilters(1, failed)).toBe(true);
		expect(showsOrderFilters(1, { ...ALL, type: "Buy Keys" })).toBe(true);
		expect(showsOrderFilters(0, failed)).toBe(false);
	});
});

describe("matchesPlayer", () => {
	const user = { name: "Heavy Weapons Guy", steamId: "76561197960287930" };
	test("a name part, any case", () => {
		expect(matchesPlayer(user, "weapons")).toBe(true);
		expect(matchesPlayer(user, "pyro")).toBe(false);
	});
	test("a SteamID in any format or a profile link must match exactly", () => {
		expect(matchesPlayer(user, "76561197960287930")).toBe(true);
		expect(matchesPlayer(user, "STEAM_0:0:11101")).toBe(true);
		expect(matchesPlayer(user, "[U:1:22202]")).toBe(true);
		expect(
			matchesPlayer(
				user,
				"https://steamcommunity.com/profiles/76561197960287930/"
			)
		).toBe(true);
		expect(matchesPlayer(user, "76561198000000001")).toBe(false);
	});
	test("empty text matches everyone; a row without a player never matches a search", () => {
		expect(matchesPlayer(user, "  ")).toBe(true);
		expect(matchesPlayer(undefined, "")).toBe(true);
		expect(matchesPlayer(undefined, "heavy")).toBe(false);
	});
});

describe("choicesOf", () => {
	test("all first, then each value once, sorted", () => {
		expect(
			choicesOf(["failed", "pending", "failed"], "All statuses", (v) =>
				v.toUpperCase()
			)
		).toEqual([
			{ label: "All statuses", value: "all" },
			{ label: "FAILED", value: "failed" },
			{ label: "PENDING", value: "pending" },
		]);
	});
});
