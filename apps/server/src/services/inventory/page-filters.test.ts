// The inventory page's type filter and its counts: a weapon kept from MvM is
// stored as its own type and listed with the weapons (#1598).
import { describe, expect, test } from "bun:test";
import { KEPT_WEAPON_ITEM_TYPE } from "@hype/game-contract";

import type { CatalogItem } from "./catalog-cache";
import { type PageFilters, pageDefs, pageFacets } from "./page-filters";

const item = (name: string, type: string) =>
	({
		name,
		price: 0,
		quality: "Epic",
		searchName: `EPIC ${name.toUpperCase()}`,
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
