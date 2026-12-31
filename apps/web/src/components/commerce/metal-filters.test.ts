import { describe, expect, test } from "bun:test";

import {
	choiceOf,
	filterMetalOrders,
	METAL_SORTS,
	METAL_WANTS,
	showsMetalTools,
} from "./metal-filters";

const row = (
	id: string,
	name: string,
	steamId: string,
	want: string,
	createdAt: string,
	expiresAt: string
) => ({ createdAt, expiresAt, id, user: { name, steamId }, want });

const ROWS = [
	row(
		"a",
		"Scout Main",
		"76561198000000011",
		"gems",
		"2026-12-01",
		"2026-12-04"
	),
	row(
		"b",
		"Medic Pal",
		"76561198000000022",
		"credits",
		"2026-12-02",
		"2026-12-03"
	),
	row(
		"c",
		"scout two",
		"76561198000000033",
		"gems",
		"2026-12-03",
		"2026-12-05"
	),
];
const ids = (rows: { id: string }[]) => rows.map((r) => r.id);
const all = { q: "", sort: "closing" as const, want: "all" as const };

describe("metal order filters", () => {
	test("closing soonest by default, newest or oldest on request", () => {
		expect(ids(filterMetalOrders(ROWS, all))).toEqual(["b", "a", "c"]);
		expect(ids(filterMetalOrders(ROWS, { ...all, sort: "newest" }))).toEqual([
			"c",
			"b",
			"a",
		]);
		expect(ids(filterMetalOrders(ROWS, { ...all, sort: "oldest" }))).toEqual([
			"a",
			"b",
			"c",
		]);
	});

	test("filters by payout and searches name or SteamID", () => {
		expect(ids(filterMetalOrders(ROWS, { ...all, want: "credits" }))).toEqual([
			"b",
		]);
		expect(ids(filterMetalOrders(ROWS, { ...all, q: "SCOUT" }))).toEqual([
			"a",
			"c",
		]);
		expect(
			ids(filterMetalOrders(ROWS, { ...all, q: "76561198000000033" }))
		).toEqual(["c"]);
		expect(
			ids(filterMetalOrders(ROWS, { ...all, q: "scout", want: "credits" }))
		).toEqual([]);
	});

	test("does not change the rows it was given", () => {
		const before = ids(ROWS);
		filterMetalOrders(ROWS, { ...all, sort: "newest" });
		expect(ids(ROWS)).toEqual(before);
	});

	test("the last order keeps the filters while one of them is on", () => {
		expect(showsMetalTools(2, all)).toBe(true);
		expect(showsMetalTools(1, all)).toBe(false);
		expect(showsMetalTools(1, { ...all, want: "credits" })).toBe(true);
		expect(showsMetalTools(1, { ...all, q: "scout" })).toBe(true);
	});

	test("an address bar value is kept only when it is a choice", () => {
		expect(choiceOf(METAL_WANTS, "gems")).toBe("gems");
		expect(choiceOf(METAL_WANTS, "keys")).toBe("all");
		expect(choiceOf(METAL_SORTS, "")).toBe("closing");
	});
});
