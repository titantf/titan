/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	type Fits,
	placeRows,
	type RowBox,
	rowKey,
	slotAt,
	slotNow,
	slotsFor,
} from "./place-slots";

const ITEMS: Record<string, string[]> = {
	help: ["support", "docs"],
	main: ["shop", "arcade"],
	menu: ["insights", "menu.help", "studio"],
};
const HEADINGS = [
	{ id: "main", title: "Sidebar" },
	{ id: "menu", title: "Account menu" },
];
const groupOf = (id: string) => (id === "menu.help" ? "help" : undefined);
const fits: Fits = (id, place) => id !== "menu.help" || place !== "help";
const rowsOf = (...open: string[]) =>
	placeRows(HEADINGS, (place) => ITEMS[place] ?? [], groupOf, new Set(open));

/** Rows of 40 px, one under the other. */
const boxesOf = (rows: ReturnType<typeof rowsOf>) =>
	new Map<string, RowBox>(
		rows.map((row, i) => [rowKey(row), { bottom: i * 40 + 40, top: i * 40 }])
	);
const at = (rows: ReturnType<typeof rowsOf>, id: string, y: number) =>
	slotAt(rows, boxesOf(rows), id, y, fits);
const spots = (rows: ReturnType<typeof rowsOf>, id: string) =>
	slotsFor(rows, id, fits).map(({ after, place }) => `${place}:${after}`);

describe("placeRows", () => {
	test("a shut submenu keeps its pages to itself, an open one lists them", () => {
		expect(rowsOf().map(rowKey)).toEqual([
			"#main",
			"shop",
			"arcade",
			"#menu",
			"insights",
			"menu.help",
			"studio",
		]);
		expect(rowsOf("menu.help").map(rowKey).slice(5)).toEqual([
			"menu.help",
			"support",
			"docs",
			"studio",
		]);
	});
});

describe("slotsFor", () => {
	test("steps through every place, and into an open submenu", () => {
		expect(spots(rowsOf("menu.help"), "shop")).toEqual([
			"main:null",
			"main:arcade",
			"menu:null",
			"menu:insights",
			"help:null",
			"help:support",
			"help:docs",
			"menu:menu.help",
			"menu:studio",
		]);
	});

	test("a submenu never lands in itself and takes its pages along", () => {
		expect(spots(rowsOf("menu.help"), "menu.help")).toEqual([
			"main:null",
			"main:shop",
			"main:arcade",
			"menu:null",
			"menu:insights",
			"menu:studio",
		]);
	});

	test("an empty open submenu still takes a page", () => {
		const rows = placeRows(
			[{ id: "menu", title: "Account menu" }],
			(place) => (place === "menu" ? ["menu.help", "studio"] : []),
			groupOf,
			new Set(["menu.help"])
		);
		expect(spots(rows, "studio")).toEqual([
			"menu:null",
			"help:null",
			"menu:menu.help",
		]);
	});

	test("knows the spot a row is on", () => {
		const rows = rowsOf("menu.help");
		for (const [id, spot] of [
			["shop", "main:null"],
			["arcade", "main:shop"],
			["docs", "help:support"],
			["studio", "menu:menu.help"],
		] as const) {
			const slots = slotsFor(rows, id, fits);
			expect(spots(rows, id)[slotNow(rows, id, slots)]).toBe(spot);
		}
	});
});

describe("slotAt", () => {
	test("stays put over its own row", () => {
		expect(at(rowsOf(), "shop", 45)).toBeNull();
		expect(at(rowsOf(), "shop", 79)).toBeNull();
	});

	test("lands on the nearest line, also in the next place", () => {
		expect(at(rowsOf(), "shop", 118)).toMatchObject({
			line: 120,
			slot: { after: "arcade", place: "main" },
		});
		expect(at(rowsOf(), "shop", 162)).toMatchObject({
			line: 160,
			slot: { after: null, place: "menu" },
		});
	});

	test("the middle of a shut submenu takes it in, the edges do not", () => {
		expect(at(rowsOf(), "shop", 220)).toMatchObject({
			line: null,
			slot: { after: "docs", into: "menu.help", place: "help" },
		});
		expect(at(rowsOf(), "shop", 238)?.slot).toMatchObject({
			after: "menu.help",
			place: "menu",
		});
	});

	test("the last page of an open submenu can step out just below itself", () => {
		const rows = rowsOf("menu.help");
		// docs is the row from 280 to 320.
		expect(at(rows, "docs", 300)).toBeNull();
		expect(at(rows, "docs", 322)).toMatchObject({
			line: 320,
			slot: { after: "menu.help", level: 0, place: "menu" },
		});
	});

	test("a row below an open submenu goes into it just above itself", () => {
		const rows = rowsOf("menu.help");
		// studio is the row from 320 to 360.
		expect(at(rows, "studio", 318)).toMatchObject({
			line: 320,
			slot: { after: "docs", level: 1, place: "help" },
		});
	});
});
