// The inventory page's filters and their counts: a weapon kept from MvM is
// stored as its own type and listed with the weapons (#1598); one item, and
// what is in the owner's collection book (#1619).
import { describe, expect, test } from "bun:test";
import { siteItemLegacyId } from "@hype/contracts/site-items";
import { itemSearchName } from "@hype/db";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import type { CatalogItem } from "./catalog-cache";
import {
	type PageFilters,
	pageDefs,
	pageFacets,
	type ToolFilter,
} from "./page-filters";

const item = (name: string, type: string) =>
	({
		name,
		price: 0,
		quality: "Epic",
		searchName: itemSearchName("Epic", name),
		type,
	}) as CatalogItem;

const owned = [
	{ count: 2, item: item("Giant Heavy's Minigun", KEPT_WEAPON_ITEM_TYPE) },
	{ count: 1, item: item("Party Minigun", "Weapon") },
	{ count: 4, item: item("Sparkles", "Trail") },
];
const filters: PageFilters = { mode: "inspect" };
const names = (query: Partial<PageFilters>) =>
	pageDefs(owned, { ...filters, ...query }).map((def) => def.item.name);

describe("a weapon kept from MvM", () => {
	test("is listed under Weapon, with and without a search", () => {
		expect(names({ category: "Weapon" })).toEqual([
			"Giant Heavy's Minigun",
			"Party Minigun",
		]);
		expect(names({ category: "Weapon", search: "giant" })).toEqual([
			"Giant Heavy's Minigun",
		]);
		expect(names({ category: "Trail" })).toEqual(["Sparkles"]);
	});

	test("is counted there, not under a filter of its own", () => {
		expect(pageFacets(owned, filters).types).toEqual([
			{ count: 3, value: "Weapon" },
			{ count: 4, value: "Trail" },
		]);
	});
});

test("a tool lists only what it can be used on, and counts only that (#4639)", () => {
	const things = [
		{ count: 900, item: item("Cash Pack", "Consumable") },
		{ count: 1, item: item("Minigun", "Weapon") },
		{ count: 3, item: item("Sparkles", "Trail") },
	];
	const found = (tool: ToolFilter) =>
		pageDefs(things, { ...filters, tool }).map((def) => def.item.name);
	expect(found("tag")).toEqual(["Minigun", "Sparkles"]);
	// A kill batch does not say which weapon made the kill.
	expect(found("strange")).toEqual(["Sparkles"]);
	expect(pageFacets(things, { ...filters, tool: "strange" }).types).toEqual([
		{ count: 3, value: "Trail" },
	]);
});

test("a chest is listed and counted under Chest, not Miscellaneous (#1077)", () => {
	const misc = (name: string, fn: string) =>
		({ ...item(name, "Miscellaneous"), function: fn }) as CatalogItem;
	const things = [
		{ count: 5, item: misc("Chest", "Chest") },
		{ count: 1, item: misc("Mystery Box", "Chest_Mystery2018") },
		{ count: 2, item: misc("Chest Fragment", "Chest_Fragment") },
	];
	expect(pageFacets(things, filters).types).toEqual([
		{ count: 6, value: "Chest" },
		{ count: 2, value: "Miscellaneous" },
	]);
	const found = (category: string) =>
		pageDefs(things, { ...filters, category }).map((def) => def.item.name);
	expect(found("Chest")).toEqual(["Chest", "Mystery Box"]);
	expect(found("Miscellaneous")).toEqual(["Chest Fragment"]);
});

test("site looks are one category, with a filter for each kind (#1781)", () => {
	const look = (type: string, legacyId: number | null) =>
		({ ...item("Look", type), legacyId }) as CatalogItem;
	const hat = siteItemLegacyId({ id: "hat-party", source: "flair" });
	const looks = [
		{ count: 2, item: look("Site Look", hat) },
		{ count: 1, item: look("Profile Theme", null) },
	];
	expect(pageFacets(looks, filters).types).toEqual([
		{ count: 3, value: "Site Look" },
		{ count: 2, value: "Site Look.hat" },
		{ count: 1, value: "Site Look.theme" },
	]);
	const found = (category: string) =>
		pageDefs(looks, { ...filters, category }).map((def) => def.item.type);
	expect(found("Site Look")).toEqual(["Site Look", "Profile Theme"]);
	expect(found("Site Look.hat")).toEqual(["Site Look"]);
	expect(found("Profile Theme")).toEqual(["Profile Theme"]);
});

test("a search finds a multi-colour name tag by its words (#1744)", () => {
	const tags = [
		{
			count: 1,
			item: item(
				"Name Tag: #5773f1B#6073efl#6a74eea#7374ecc#7c74eak #8575e9K#8e75e7n#9875e5i#a176e4g#aa76e2h#b476e0t",
				"Limited Name Tag"
			),
		},
		{ count: 1, item: item("Black Trail", "Trail") },
	];
	const found = (search: string) =>
		pageDefs(tags, { ...filters, search }).map((def) => def.item.type);
	expect(found("black knight")).toEqual(["Limited Name Tag"]);
	expect(found("Knight epic")).toEqual(["Limited Name Tag"]);
	expect(found("black")).toHaveLength(2);
	expect(found("5773f1")).toEqual([]);
});

describe("one item, and the collection book (#1619)", () => {
	const known = (id: string, legacyId: number | null, name: string) =>
		({ ...item(name, "Trail"), id, legacyId }) as CatalogItem;
	const SPARKLES = "a".repeat(24);
	const defs = [
		{ count: 2, item: known(SPARKLES, 12, "Sparkles") },
		{ count: 1, item: known("b".repeat(24), null, "Smoke") },
		{ count: 5, item: known("c".repeat(24), 13, "Dust Trail") },
	];
	const ownBook = {
		collected: new Set([SPARKLES]),
		holds: new Set([SPARKLES, "b".repeat(24)]),
	};
	const listed = (query: Partial<PageFilters>) =>
		pageDefs(defs, { ...filters, ...query }).map((def) => def.item.name);

	test("lists the copies of one item, by its id or its old number", () => {
		expect(listed({ item: SPARKLES.toUpperCase() })).toEqual(["Sparkles"]);
		expect(listed({ item: "13" })).toEqual(["Dust Trail"]);
		expect(listed({ item: "14" })).toEqual([]);
	});

	test("lists what is in the book, and what it still has a place for", () => {
		expect(listed({ book: "in", ownBook })).toEqual(["Sparkles"]);
		expect(listed({ book: "missing", ownBook })).toEqual(["Smoke"]);
	});

	test("counts both choices, whichever is on", () => {
		expect(pageFacets(defs, { ...filters, ownBook }).book).toEqual({
			in: 2,
			missing: 1,
		});
		const facets = pageFacets(defs, { ...filters, book: "in", ownBook });
		expect(facets.book).toEqual({ in: 2, missing: 1 });
		expect(facets.types).toEqual([{ count: 2, value: "Trail" }]);
	});

	test("counts no book for another player's items", () => {
		expect(pageFacets(defs, filters)).not.toHaveProperty("book");
	});
});
