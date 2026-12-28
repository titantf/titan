/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { PETS_PUBLIC } from "@hype/contracts/pets";

import {
	categoryFromParam,
	filtersFromParams,
	type GridFilters,
	inventoryCategories,
	inventoryMemory,
	rememberedFilters,
	withCategory,
	withFilters,
} from "./category-url";

describe("what the inventory keeps for the next visit", () => {
	test("your own page keeps the sort and every filter", () => {
		const { choices, name, notKept } = inventoryMemory(false);
		expect(name).toBe("inventory");
		expect(choices.split(" ")).toContain("rarity");
		expect(notKept).toBe("");
	});

	test("a profile keeps the sort alone, apart from your own page (#3638)", () => {
		const { choices, name, notKept } = inventoryMemory(true);
		expect(name).not.toBe(inventoryMemory(false).name);
		const saved = choices
			.split(" ")
			.filter((choice) => !notKept.split(" ").includes(choice));
		expect(saved).toEqual(["sort"]);
	});
});

describe("the inventory's category in the address", () => {
	test("reads a category whatever its case, and the old links' names", () => {
		expect(categoryFromParam("Chest", true)).toBe("Chest");
		expect(categoryFromParam("chests", true)).toBe("Chest");
		expect(categoryFromParam("cosmetics", true)).toBe("Site Look");
		expect(categoryFromParam("Profile Theme", true)).toBe("Site Look.theme");
		expect(categoryFromParam("name tag", true)).toBe("Name Tag");
		expect(categoryFromParam("Medal", true)).toBe("Medal");
		expect(categoryFromParam("medal", false)).toBe("Medal");
	});

	test("reads the names players see", () => {
		expect(categoryFromParam("title", true)).toBe("Player Title");
		expect(categoryFromParam("Battle Cry", false)).toBe("Battle Call");
	});

	test("a type the list does not know yet still gets a chip", () => {
		expect(inventoryCategories(false, ["Trail", "Sticker"]).at(-1)).toBe(
			"Sticker"
		);
		expect(categoryFromParam("sticker", false, ["Sticker"])).toBe("Sticker");
		expect(categoryFromParam("sticker", false)).toBe("Any");
	});

	test("pets show once they are public, or once you own one (#1608)", () => {
		for (const type of ["Pet", "Pet Egg", "Pet Food"]) {
			expect(inventoryCategories(true).includes(type)).toBe(PETS_PUBLIC);
			expect(inventoryCategories(true, [type])).toContain(type);
		}
	});

	test("presents are a category in every inventory (#1778)", () => {
		expect(categoryFromParam("presents", true)).toBe("Present");
		expect(categoryFromParam("Present", false)).toBe("Present");
		expect(inventoryCategories(false)).toContain("Present");
	});

	test("a weapon kept from MvM is under Weapon (#1598)", () => {
		expect(categoryFromParam("Custom Weapon", true)).toBe("Weapon");
		expect(inventoryCategories(true, ["Custom Weapon"])).toEqual(
			inventoryCategories(true)
		);
	});

	test("no category or an unknown one shows every item", () => {
		for (const param of [null, undefined, "", "nonsense"]) {
			expect(categoryFromParam(param, true)).toBe("Any");
		}
	});

	test("site looks come first, in every inventory (#1781)", () => {
		expect(inventoryCategories(false).slice(0, 2)).toEqual([
			"Any",
			"Site Look",
		]);
		expect(inventoryCategories(true).slice(0, 3)).toEqual([
			"Any",
			"Site Look",
			"Chest",
		]);
	});

	test("a kind of site look is a category without a chip of its own", () => {
		expect(categoryFromParam("site look.HAT", false)).toBe("Site Look.hat");
		expect(categoryFromParam("Site Look.nonsense", false)).toBe("Any");
		expect(inventoryCategories(false, ["Site Look", "Site Look.hat"])).toEqual(
			inventoryCategories(false)
		);
	});

	test("tools and Paint Cans are under Consumable (#1829)", () => {
		expect(categoryFromParam("Strangifier", true)).toBe("Consumable.tool");
		expect(categoryFromParam("paint can", false)).toBe("Consumable.paint");
		const chips = inventoryCategories(true, ["Consumable", "Consumable.tool"]);
		expect(chips).toEqual(inventoryCategories(true));
		expect(chips).toContain("Consumable");
		for (const type of ["Naming Tag", "Paint Can", "Strangifier"]) {
			expect(chips).not.toContain(type);
		}
	});

	test("every category is listed once", () => {
		for (const mine of [true, false]) {
			const all = inventoryCategories(mine);
			expect(new Set(all).size).toBe(all.length);
			expect(all).toContain("Chest");
		}
	});

	test("setting a category keeps the rest of the address", () => {
		expect(withCategory("", "Chest")).toBe("?category=Chest");
		expect(withCategory("card=7", "Name Tag")).toBe(
			"?card=7&category=Name+Tag"
		);
		expect(withCategory("category=Chest&card=7", "Any")).toBe("?card=7");
		expect(withCategory("category=Chest", "Any")).toBe("");
	});
});

describe("the inventory's search and filters in the address", () => {
	const DEFAULTS: GridFilters = {
		book: "",
		broken: "",
		fresh: false,
		gender: "",
		item: "",
		map: "",
		order: 1,
		quality: "",
		search: "",
		shiny: false,
		tradable: false,
		unusual: false,
	};

	test("what is written is what Back reads", () => {
		for (const filters of [
			DEFAULTS,
			{ ...DEFAULTS, order: 3, search: "party hat" },
			{ ...DEFAULTS, fresh: true, order: 8, search: "50% & more" },
			{ ...DEFAULTS, quality: "Mythic", tradable: true },
			{ ...DEFAULTS, search: "title", unusual: true },
			{ ...DEFAULTS, shiny: true },
			{ ...DEFAULTS, book: "in" as const },
			{ ...DEFAULTS, book: "missing" as const, item: "42" },
			{ ...DEFAULTS, broken: "hide" as const },
			{ ...DEFAULTS, broken: "only" as const, quality: "Mythic" },
			{ ...DEFAULTS, map: "Coal Town", quality: "Rare" },
			{ ...DEFAULTS, gender: "female" as const },
			{ ...DEFAULTS, item: "6b17c15cc0fdef37b62cd290" },
		]) {
			const address = withFilters("", filters);
			expect(filtersFromParams(new URLSearchParams(address))).toEqual(filters);
		}
	});

	test("the default view leaves the address clean", () => {
		expect(withFilters("", DEFAULTS)).toBe("");
		expect(
			withFilters(
				"q=hat&sort=3&new=1&rarity=Epic&tradable=1&unusual=1&shiny=1",
				DEFAULTS
			)
		).toBe("");
		expect(withFilters("", { ...DEFAULTS, search: "  " })).toBe("");
	});

	test("the category and the rest stay", () => {
		expect(
			withFilters("category=Trail&card=7", { ...DEFAULTS, search: "hat" })
		).toBe("?category=Trail&card=7&q=hat");
		expect(withCategory("q=hat&sort=3", "Trail")).toBe(
			"?q=hat&sort=3&category=Trail"
		);
	});

	test("a rarity reads whatever its case", () => {
		const params = new URLSearchParams("rarity=mythic&tradable=yes");
		expect(filtersFromParams(params)).toMatchObject({
			quality: "Mythic",
			tradable: false,
		});
	});

	test("only a real item and a known book filter are read (#1619)", () => {
		for (const query of ["item=hat&book=yes", "item=&book=", "item=12%20"]) {
			expect(filtersFromParams(new URLSearchParams(query))).toEqual(DEFAULTS);
		}
	});

	test("broken weapons are hidden, listed alone, or neither (#1599)", () => {
		expect(filtersFromParams(new URLSearchParams("broken=1"))).toEqual(
			DEFAULTS
		);
		expect(
			rememberedFilters("/inventory/me?broken=hide", DEFAULTS).broken
		).toBe("hide");
	});

	test("pets of one gender, or every item (#2017)", () => {
		expect(filtersFromParams(new URLSearchParams("gender=both"))).toEqual(
			DEFAULTS
		);
		expect(
			rememberedFilters("/inventory/me?gender=male", DEFAULTS).gender
		).toBe("male");
	});

	test("an unknown sort is the default one", () => {
		for (const sort of ["", "0", "99", "1.5", "name"]) {
			expect(filtersFromParams(new URLSearchParams({ sort })).order).toBe(1);
		}
	});

	test("remembered choices leave the search and the item alone (#1771)", () => {
		const now = { ...DEFAULTS, quality: "Rare", search: "hat" };
		expect(
			rememberedFilters("/inventory/me?sort=2&unusual=1&shiny=1&q=old", now)
		).toEqual({
			...DEFAULTS,
			order: 2,
			search: "hat",
			shiny: true,
			unusual: true,
		});
	});

	test("the map of a kept weapon is remembered and has a limit (#1652)", () => {
		expect(rememberedFilters("/inventory/me?map=Coal+Town", DEFAULTS).map).toBe(
			"Coal Town"
		);
		const long = new URLSearchParams({ map: ` ${"x".repeat(200)}` });
		expect(filtersFromParams(long).map).toBe("x".repeat(80));
	});
});
