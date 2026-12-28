/// <reference types="bun" />
// The list of the Petdex (#3608): its address, search, filters and order.
import { expect, test } from "bun:test";

import {
	type DexCard,
	dexCardsFor,
	dexHref,
	isDexFiltered,
	NO_DEX_FILTERS,
	parseDexFilters,
} from "./dex-list";

const card = (
	id: number,
	name: string,
	more: Partial<DexCard> = {}
): DexCard => ({
	added: "2026-12-17",
	eggs: ["common"],
	exist: 10,
	id,
	isNew: false,
	name,
	rarities: ["Common"],
	...more,
});

const SEAL = card(1, "Seal");
const SPY = card(7, "Spy", {
	eggs: ["rare", "epic"],
	exist: 2,
	rarities: ["Common", "Mythic"],
});
const BREAD = card(70, "Bread Monster", {
	added: "2026-12-23",
	exist: 0,
	isNew: true,
	rarities: [],
});
const LATEST = card(71, "Antlion", { added: null, isNew: true });
const CARDS = [SEAL, SPY, BREAD, LATEST];

const names = (
	filters: Partial<typeof NO_DEX_FILTERS>,
	mine: Parameters<typeof dexCardsFor>[2] = null
) =>
	dexCardsFor(CARDS, { ...NO_DEX_FILTERS, ...filters }, mine).map(
		({ name }) => name
	);

test("an address and its filters say the same", () => {
	const href = "/pets?egg=rare&found=no&new=1&q=spy&rarity=Mythic&sort=name";
	const params = Object.fromEntries(new URL(href, "https://x.y").searchParams);
	expect(dexHref(parseDexFilters(params))).toBe(href);
	expect(dexHref(NO_DEX_FILTERS)).toBe("/pets");
});

test("unknown words in the address are left out", () => {
	expect(
		parseDexFilters({ egg: "gold", found: "maybe", new: "yes", sort: "x" })
	).toEqual(NO_DEX_FILTERS);
	expect(parseDexFilters({ q: ["  bread   monster ", "b"] }).q).toBe(
		"bread monster"
	);
});

test("an order alone is no filter", () => {
	expect(isDexFiltered({ ...NO_DEX_FILTERS, sort: "name" })).toBe(false);
	expect(isDexFiltered({ ...NO_DEX_FILTERS, isNew: true })).toBe(true);
	expect(isDexFiltered({ ...NO_DEX_FILTERS, q: "a" })).toBe(true);
});

test("a search is a part of the name or the number", () => {
	expect(names({ q: "MONSTER" })).toEqual(["Bread Monster"]);
	for (const q of ["7", "007", "#007"]) {
		expect(names({ q })).toEqual(["Spy"]);
	}
	expect(names({ q: "dragon" })).toEqual([]);
});

test("each filter keeps its own species", () => {
	expect(names({ isNew: true })).toEqual(["Bread Monster", "Antlion"]);
	expect(names({ egg: "epic" })).toEqual(["Spy"]);
	expect(names({ rarity: "Mythic" })).toEqual(["Spy"]);
});

test("found needs the viewer's own book", () => {
	const mine = new Map([
		[1, { found: true, now: 0 }],
		[7, { found: false, now: 0 }],
	]);
	expect(names({ found: "yes" }, mine)).toEqual(["Seal"]);
	expect(names({ found: "no" }, mine)).toEqual([
		"Spy",
		"Bread Monster",
		"Antlion",
	]);
	expect(names({ found: "yes" })).toHaveLength(CARDS.length);
});

test("the four orders", () => {
	expect(names({})).toEqual(["Seal", "Spy", "Bread Monster", "Antlion"]);
	expect(names({ sort: "newest" })).toEqual([
		"Antlion",
		"Bread Monster",
		"Spy",
		"Seal",
	]);
	expect(names({ sort: "name" })).toEqual([
		"Antlion",
		"Bread Monster",
		"Seal",
		"Spy",
	]);
	expect(names({ sort: "rarest" })).toEqual([
		"Bread Monster",
		"Spy",
		"Seal",
		"Antlion",
	]);
});
