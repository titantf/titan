import { describe, expect, test } from "bun:test";
import { catalogSlug } from "@hype/contracts/item-catalog";
import type { CatalogItem } from "@hype/contracts/item-catalog-schemas";

import {
	catalogEntry,
	catalogFacets,
	filterCatalog,
	isCatalogItem,
	shownInCatalog,
} from "./list";

const item = (over: Partial<CatalogItem> & { id: string }): CatalogItem => {
	const base: CatalogItem = {
		currency: "credits",
		description: "",
		effect: null,
		featured: false,
		giftable: false,
		id: over.id,
		image: "items/x.png",
		legacyId: null,
		levelRange: null,
		marketable: true,
		name: "Item",
		parentId: null,
		previewable: false,
		price: 0,
		quality: "Common",
		retired: false,
		sale: 0,
		salePrice: 0,
		season: null,
		set: null,
		slug: "",
		soldIn: null,
		sources: [],
		status: "unknown",
		tradable: true,
		type: "Miscellaneous",
		typeExplanation: null,
	};
	const merged = { ...base, ...over };
	return { ...merged, slug: catalogSlug(merged) };
};

const entries = [
	catalogEntry(
		item({
			id: "a",
			legacyId: 10,
			name: "Battle Call: Trager",
			price: 500,
			quality: "Rare",
			salePrice: 500,
			sources: ["shop"],
			status: "now",
			type: "Battle Call",
		}),
		new Date("2020-01-01"),
		{ total: 5, week: 5 }
	),
	catalogEntry(
		item({
			id: "b",
			legacyId: 20,
			name: "Pumpkin Hat",
			quality: "Legendary",
			season: "Halloween 2017",
			sources: ["event"],
			status: "gone",
			tradable: false,
		}),
		new Date("2021-01-01")
	),
	catalogEntry(
		item({
			id: "c",
			name: "Card One",
			price: 100,
			quality: "Common",
			salePrice: 100,
			set: "Series 1: The Nine",
			sources: ["craft", "drop"],
			status: "now",
			type: "Trading Card",
		}),
		new Date("2022-01-01"),
		{ total: 20, week: 1 }
	),
];

const query = {
	order: "newest" as const,
	quality: "",
	search: "",
	season: "",
	source: "" as const,
	status: "" as const,
	tradable: "" as const,
	type: "",
};
const ids = (list: { item: CatalogItem }[]) => list.map((e) => e.item.id);

describe("filterCatalog", () => {
	test("newest first by default, every item", () => {
		expect(ids(filterCatalog(entries, query))).toEqual(["c", "b", "a"]);
	});

	test("search finds the new type name of a stored type", () => {
		expect(
			ids(filterCatalog(entries, { ...query, search: "battle cry" }))
		).toEqual(["a"]);
		expect(
			ids(filterCatalog(entries, { ...query, search: "PUMPKIN" }))
		).toEqual(["b"]);
	});

	test("type (by its new name), rarity, source, season and tradable filters", () => {
		expect(
			ids(filterCatalog(entries, { ...query, type: "Battle Cry" }))
		).toEqual(["a"]);
		expect(
			ids(filterCatalog(entries, { ...query, quality: "Legendary" }))
		).toEqual(["b"]);
		expect(ids(filterCatalog(entries, { ...query, source: "drop" }))).toEqual([
			"c",
		]);
		expect(
			ids(filterCatalog(entries, { ...query, season: "Halloween 2017" }))
		).toEqual(["b"]);
		expect(ids(filterCatalog(entries, { ...query, tradable: "no" }))).toEqual([
			"b",
		]);
		expect(ids(filterCatalog(entries, { ...query, tradable: "yes" }))).toEqual([
			"c",
			"a",
		]);
	});

	test("obtainable now and no longer obtainable (#1622)", () => {
		expect(ids(filterCatalog(entries, { ...query, status: "now" }))).toEqual([
			"c",
			"a",
		]);
		expect(ids(filterCatalog(entries, { ...query, status: "gone" }))).toEqual([
			"b",
		]);
	});

	test("sorts by name, rarity and price (unpriced items last)", () => {
		expect(ids(filterCatalog(entries, { ...query, order: "name" }))).toEqual([
			"a",
			"c",
			"b",
		]);
		expect(ids(filterCatalog(entries, { ...query, order: "rarity" }))).toEqual([
			"b",
			"a",
			"c",
		]);
		expect(ids(filterCatalog(entries, { ...query, order: "price" }))).toEqual([
			"a",
			"c",
			"b",
		]);
		expect(
			ids(filterCatalog(entries, { ...query, order: "price-asc" }))
		).toEqual(["c", "a", "b"]);
	});

	test("best selling: the week and all time, unsold items last", () => {
		expect(
			ids(filterCatalog(entries, { ...query, order: "sold-week" }))
		).toEqual(["a", "c", "b"]);
		expect(ids(filterCatalog(entries, { ...query, order: "sold" }))).toEqual([
			"c",
			"a",
			"b",
		]);
	});
});

describe("a weapon kept from MvM (#1598)", () => {
	const kept = catalogEntry(
		item({ id: "k", name: "Giant Heavy's Minigun", type: "Custom Weapon" }),
		new Date("2023-01-01")
	);
	const all = [...entries, kept];

	test("is under Weapon, by either name of the type", () => {
		for (const type of ["Weapon", "Custom Weapon"]) {
			expect(ids(filterCatalog(all, { ...query, type }))).toEqual(["k"]);
		}
	});

	test("adds no second weapon filter", () => {
		expect(catalogFacets(all).types).toEqual([
			"Battle Call",
			"Miscellaneous",
			"Trading Card",
			"Weapon",
		]);
	});
});

test("the kinds of site look come after their type (#1781)", () => {
	const theme = catalogEntry(
		item({ id: "t", name: "Blueprint", type: "Profile Theme" }),
		new Date("2024-01-01")
	);
	const all = [...entries, theme];
	expect(catalogFacets(all).types).toEqual([
		"Battle Call",
		"Miscellaneous",
		"Site Look",
		"Site Look.theme",
		"Trading Card",
	]);
	for (const type of ["Site Look", "Site Look.theme", "Profile Theme"]) {
		expect(filterCatalog(all, { ...query, type })).toEqual([theme]);
	}
});

describe("isCatalogItem", () => {
	test("lists an item with a name", () => {
		expect(isCatalogItem({ name: "Hat", type: "Badge" })).toBe(true);
	});
	test("drops the old site's empty entry and items without a name", () => {
		expect(isCatalogItem({ name: "None", type: "None" })).toBe(false);
		expect(isCatalogItem({ name: " ", type: "Consumable" })).toBe(false);
		expect(isCatalogItem({ type: "Consumable" })).toBe(false);
	});
});

describe("shownInCatalog", () => {
	const held = new Set(["kept"]);
	test("lists every item that is not retired", () => {
		expect(shownInCatalog("live", false, held)).toBe(true);
	});
	test("keeps a retired item somebody holds", () => {
		expect(shownInCatalog("kept", true, held)).toBe(true);
	});
	test("drops a retired item nobody holds", () => {
		expect(shownInCatalog("test-item", true, held)).toBe(false);
	});
});

describe("catalogFacets", () => {
	test("lists the values some item has, rarities in rarity order", () => {
		expect(catalogFacets(entries)).toEqual({
			qualities: ["Common", "Rare", "Legendary"],
			seasons: ["Halloween 2017"],
			types: ["Battle Call", "Miscellaneous", "Trading Card"],
		});
	});
});
