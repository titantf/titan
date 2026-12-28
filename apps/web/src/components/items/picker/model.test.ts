/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { weaponWear } from "@hype/contracts/weapon-wear";

import {
	EMPTY_QUERY,
	hasShinyChoice,
	hasTradableChoice,
	hasUnusualChoice,
	type PickerItem,
	pickerFacets,
	pickerOffer,
	pickerResults,
	pickerSorts,
	usableQuery,
} from "./model";

const item = (id: string, fields: Partial<PickerItem> = {}): PickerItem => ({
	id,
	image: "",
	name: `Item ${id}`,
	quality: "Rare",
	type: "Trail",
	...fields,
});

const ITEMS: PickerItem[] = [
	item("a", {
		addedAt: "2026-12-01T00:00:00Z",
		name: "#ff0000Okami Trail",
		valueCents: 900,
	}),
	item("b", {
		addedAt: "2026-12-03T00:00:00Z",
		name: "Battle Horn",
		quality: "Legendary",
		type: "Battle Call",
		valueCents: 300,
	}),
	item("c", {
		addedAt: "2026-12-02T00:00:00Z",
		blocked: "Favourited.",
		name: "Blue Trail",
		valueCents: 5000,
	}),
	item("d", {
		addedAt: "2026-12-04T00:00:00Z",
		classes: ["Scout"],
		name: "Scattergun",
		quality: "titanium",
		type: "Weapon",
		valueCents: 1200,
	}),
];

const ids = (items: PickerItem[]) => items.map((i) => i.id);
const run = (query: Partial<typeof EMPTY_QUERY>, picked: string[] = []) =>
	ids(pickerResults(ITEMS, { ...EMPTY_QUERY, ...query }, new Set(picked)));

describe("item picker", () => {
	test("search matches every word in the plain name, type or quality", () => {
		expect(run({ search: "okami" })).toEqual(["a"]);
		expect(run({ search: "trail RARE" })).toEqual(["a", "c"]);
		expect(run({ search: "battle call" })).toEqual(["b"]);
		expect(run({ search: "ff0000" })).toEqual([]);
	});

	test("filters by type, quality (any case) and class", () => {
		expect(run({ type: "Weapon" })).toEqual(["d"]);
		expect(run({ quality: "Titanium" })).toEqual(["d"]);
		expect(run({ cls: "Scout" })).toEqual(["d"]);
		expect(run({ pickedOnly: true }, ["b", "c"])).toEqual(["b", "c"]);
	});

	test("tradable only drops copies marked untradable, keeps unknown ones", () => {
		const list = [
			item("t", { tradable: true }),
			item("u", { tradable: false }),
			item("n"),
		];
		expect(
			ids(
				pickerResults(list, { ...EMPTY_QUERY, tradableOnly: true }, new Set())
			)
		).toEqual(["n", "t"]);
		expect(hasTradableChoice(list)).toBe(true);
		expect(hasTradableChoice([item("t", { tradable: true }), item("n")])).toBe(
			false
		);
	});

	test("Unusual copies have a filter and are found by their effect (#1724)", () => {
		const list = [
			item("plain"),
			item("flames", { unusual: { id: 13, name: "Burning Flames" } }),
			item("beams", { unusual: { id: 17, name: "Sunbeams" } }),
		];
		const find = (query: Partial<typeof EMPTY_QUERY>) =>
			ids(pickerResults(list, { ...EMPTY_QUERY, ...query }, new Set()));
		expect(find({ unusualOnly: true })).toEqual(["beams", "flames"]);
		expect(find({ search: "unusual" })).toEqual(["beams", "flames"]);
		expect(find({ search: "sunbeams" })).toEqual(["beams"]);
		expect(hasUnusualChoice(list)).toBe(true);
		expect(hasUnusualChoice([item("plain")])).toBe(false);
	});

	test("Shiny copies have a filter and are found by the word (#313)", () => {
		const list = [item("plain"), item("glint", { shiny: true })];
		const find = (query: Partial<typeof EMPTY_QUERY>) =>
			ids(pickerResults(list, { ...EMPTY_QUERY, ...query }, new Set()));
		expect(find({ shinyOnly: true })).toEqual(["glint"]);
		expect(find({ search: "shiny" })).toEqual(["glint"]);
		expect(hasShinyChoice(list)).toBe(true);
		expect(hasShinyChoice([item("plain")])).toBe(false);
	});

	test("sorts, with items that cannot be picked last but still listed", () => {
		expect(run({ sort: "newest" })).toEqual(["d", "b", "a", "c"]);
		expect(run({ sort: "oldest" })).toEqual(["a", "b", "d", "c"]);
		expect(run({ sort: "value-desc" })).toEqual(["d", "a", "b", "c"]);
		expect(run({ sort: "value-asc" })).toEqual(["b", "a", "d", "c"]);
		expect(run({ sort: "name" })).toEqual(["b", "a", "d", "c"]);
		expect(run({ sort: "rarity" })).toEqual(["d", "b", "a", "c"]);
	});

	test("site looks are one type, with their kinds under it (#1781)", () => {
		const looks = [
			item("trail", { type: "Trail" }),
			item("theme", { type: "Profile Theme" }),
		];
		expect(pickerFacets(looks).types.map((f) => f.value)).toEqual([
			"Site Look",
			"Site Look.theme",
			"Trail",
		]);
		const find = (type: string) =>
			ids(pickerResults(looks, { ...EMPTY_QUERY, type }, new Set()));
		expect(find("Site Look")).toEqual(["theme"]);
		expect(find("Site Look.theme")).toEqual(["theme"]);
	});

	test("filter options and sorts come from the data", () => {
		const facets = pickerFacets(ITEMS);
		expect(facets.types.map((f) => f.value)).toEqual([
			"Battle Call",
			"Trail",
			"Weapon",
		]);
		expect(facets.qualities.map((f) => f.value)).toEqual([
			"Titanium",
			"Legendary",
			"Rare",
		]);
		expect(facets.qualities.find((f) => f.value === "Rare")?.count).toBe(2);
		expect(facets.classes).toEqual([{ count: 1, value: "Scout" }]);
		expect(pickerSorts([item("x")])).toEqual(["popular", "rarity", "name"]);
		expect(pickerSorts(ITEMS)).toContain("value-desc");
		expect(pickerSorts([item("x")], true)).toEqual([
			"given",
			"popular",
			"rarity",
			"name",
		]);
	});

	test("the suggested order keeps the feature's order", () => {
		const order = pickerResults(
			[item("z"), item("a"), item("m")],
			{ ...EMPTY_QUERY, sort: "given" },
			new Set()
		);
		expect(ids(order)).toEqual(["z", "a", "m"]);
	});

	test("search finds a type by the name players see", () => {
		expect(run({ search: "battle cry" })).toEqual(["b"]);
	});

	test("Popular puts keys and metal first, then the most valuable (#1366)", () => {
		const bag = [
			item("hat", { name: "Team Captain", valueCents: 4000 }),
			item("scrap", { name: "Scrap Metal" }),
			item("cheap", { name: "Bonk Boy", valueCents: 100 }),
			item("key", { name: "Mann Co. Supply Crate Key" }),
			item("ref", { name: "Refined Metal" }),
			item("bar", { name: "Gold Bar", type: "Metal" }),
		];
		expect(EMPTY_QUERY.sort).toBe("popular");
		expect(ids(pickerResults(bag, EMPTY_QUERY, new Set()))).toEqual([
			"key",
			"ref",
			"scrap",
			"bar",
			"hat",
			"cheap",
		]);
	});

	test("TF2 backpack qualities filter and rank (#1366)", () => {
		const bag = [
			item("u", { quality: "Unique" }),
			item("s", { quality: "Strange" }),
			item("x", { quality: "Unusual" }),
			item("c", { quality: "Collector's" }),
		];
		const only = (quality: string) =>
			ids(pickerResults(bag, { ...EMPTY_QUERY, quality }, new Set()));
		expect(only("Strange")).toEqual(["s"]);
		expect(only("unusual")).toEqual(["x"]);
		expect(only("Collector's")).toEqual(["c"]);
		expect(pickerFacets(bag).qualities.map((f) => f.value)).toEqual([
			"Unusual",
			"Collector's",
			"Strange",
			"Unique",
		]);
		expect(
			ids(pickerResults(bag, { ...EMPTY_QUERY, sort: "rarity" }, new Set()))
		).toEqual(["x", "c", "s", "u"]);
	});

	test("a big inventory stays whole", () => {
		const many = Array.from({ length: 1500 }, (_, n) =>
			item(String(n), { type: n % 2 ? "Trail" : "Weapon" })
		);
		const all = pickerResults(many, EMPTY_QUERY, new Set());
		expect(all).toHaveLength(1500);
		expect(
			pickerResults(many, { ...EMPTY_QUERY, type: "Trail" }, new Set())
		).toHaveLength(750);
	});
});

describe("what a copy has", () => {
	const list = [
		item("low", { level: 3 }),
		item("high", { level: 90, paint: { hex: "#e6e6e6" } as never }),
		item("none"),
	];

	test("sorts by level, offered only when a copy has one", () => {
		const query = { ...EMPTY_QUERY, sort: "level" as const };
		expect(ids(pickerResults(list, query, new Set()))).toEqual([
			"high",
			"low",
			"none",
		]);
		expect(pickerSorts(list)).toContain("level");
		expect(pickerSorts([item("none")])).not.toContain("level");
	});

	test("sorts the most worn first, offered only when a weapon wears (#1898)", () => {
		const wear = (left: number) => ({
			wear: weaponWear({ durability: left, source: "robot" }),
		});
		const weapons = [
			item("never"),
			item("reinforced", wear(600)),
			item("worn", wear(60)),
			item("full", wear(400)),
			item("used", wear(61)),
		];
		const query = { ...EMPTY_QUERY, sort: "worn" as const };
		expect(ids(pickerResults(weapons, query, new Set()))).toEqual([
			"worn",
			"used",
			"full",
			"reinforced",
			"never",
		]);
		expect(pickerSorts(weapons)).toContain("worn");
		expect(pickerSorts(list)).not.toContain("worn");
	});

	test("sorts the strongest pet first, offered only with a pet (#3611)", () => {
		const pet = (attack: number) => ({
			pet: { stats: { attack, defence: 50, health: 50 } } as never,
		});
		const pets = [item("weak", pet(40)), item("none"), item("strong", pet(90))];
		const query = { ...EMPTY_QUERY, sort: "strength" as const };
		expect(ids(pickerResults(pets, query, new Set()))).toEqual([
			"strong",
			"weak",
			"none",
		]);
		expect(pickerSorts(pets)).toContain("strength");
		expect(pickerSorts(list)).not.toContain("strength");
	});

	test("Painted only, offered when some are painted and some are not", () => {
		const query = { ...EMPTY_QUERY, paintedOnly: true };
		expect(ids(pickerResults(list, query, new Set()))).toEqual(["high"]);
		expect(pickerOffer(list).painted).toBe(true);
		expect(pickerOffer([item("none")]).painted).toBe(false);
	});
});

describe("the query that counts", () => {
	const asked = {
		...EMPTY_QUERY,
		paintedOnly: true,
		sort: "level" as const,
		type: "Pet",
	};
	const VISIT = { kept: false, picks: 0 };
	const BACK = { kept: true, picks: 0 };

	test("a sort and a switch the items have no use for are off", () => {
		const used = usableQuery(asked, pickerOffer(ITEMS), VISIT);
		expect(used.sort).toBe("popular");
		expect(used.paintedOnly).toBe(false);
		expect(used.type).toBe("Pet");
	});

	test("Picked is off once nothing is picked", () => {
		const picked = { ...EMPTY_QUERY, pickedOnly: true };
		const offer = pickerOffer(ITEMS);
		expect(usableQuery(picked, offer, VISIT).pickedOnly).toBe(false);
		const some = { kept: false, picks: 2 };
		expect(usableQuery(picked, offer, some).pickedOnly).toBe(true);
	});

	test("a type kept from an earlier visit counts only while an item has it", () => {
		expect(usableQuery(asked, pickerOffer(ITEMS), BACK).type).toBe("");
		const pets = pickerOffer([item("p", { type: "Pet" })]);
		expect(usableQuery(asked, pets, BACK).type).toBe("Pet");
	});
});

test("a present is found as the present, never by the item inside", () => {
	const wrapped = item("w", {
		name: "Golden Horn",
		quality: "Legendary",
		wrap: { at: "2026-12-20T00:00:00Z", by: null, self: false },
	});
	const search = (words: string) =>
		pickerResults([wrapped], { ...EMPTY_QUERY, search: words }, new Set());
	expect(search("golden")).toEqual([]);
	expect(search("present")).toEqual([wrapped]);
	expect(pickerFacets([wrapped]).types.map(({ value }) => value)).toEqual([
		"Present",
	]);
});
