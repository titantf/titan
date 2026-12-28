/// <reference types="bun" />
// Finding items in the Collection Book (#1771).
import { describe, expect, test } from "bun:test";

import {
	BOOK_LISTS,
	type BookQuery,
	bookQualities,
	bookSections,
	bookWeapons,
	isBookFiltered,
	PROFILE_BOOK_LISTS,
	WEAPONS_SECTION,
} from "./collection-filter";
import type { CollectionItem, CollectionSection } from "./types";

const item = (
	name: string,
	quality: string,
	fields: Partial<CollectionItem> = {}
): CollectionItem => ({
	available: false,
	image: "",
	itemId: name,
	name,
	owned: false,
	quality,
	...fields,
});
const section = (key: string, items: CollectionItem[]): CollectionSection => ({
	count: items.filter((one) => one.owned).length,
	items,
	key,
	title: key,
	total: items.length,
});

const SECTIONS = [
	section("trails", [
		item("Blue Trail", "Common", { owned: true }),
		item("Zap Trail", "Rare", { available: true }),
		item("Ash Trail", "Legendary"),
	]),
	section("hats", [item("Party Hat", "Rare")]),
];
const ALL: BookQuery = {
	quality: "",
	search: "",
	section: "",
	sort: "given",
	state: "",
};
const show = (query: Partial<BookQuery>) =>
	bookSections(SECTIONS, { ...ALL, ...query }).map((one) => [
		one.section.key,
		...one.items.map(({ name }) => name),
	]);

describe("the book", () => {
	test("finds items by name, rarity and section", () => {
		expect(show({ search: "ash" })).toEqual([["trails", "Ash Trail"]]);
		expect(show({ quality: "Rare" })).toEqual([
			["trails", "Zap Trail"],
			["hats", "Party Hat"],
		]);
		expect(show({ section: "hats" })).toEqual([["hats", "Party Hat"]]);
	});

	test("filters to missing, slotted and what can be slotted now", () => {
		expect(show({ state: "missing" })).toEqual([
			["trails", "Zap Trail", "Ash Trail"],
			["hats", "Party Hat"],
		]);
		expect(show({ state: "owned" })).toEqual([["trails", "Blue Trail"]]);
		expect(show({ state: "available" })).toEqual([["trails", "Zap Trail"]]);
	});

	test("sorts inside a section, and keeps the section's own totals", () => {
		expect(show({ section: "trails", sort: "rarity" })).toEqual([
			["trails", "Ash Trail", "Zap Trail", "Blue Trail"],
		]);
		expect(show({ section: "trails", sort: "name" })).toEqual([
			["trails", "Ash Trail", "Blue Trail", "Zap Trail"],
		]);
		const [trails] = bookSections(SECTIONS, { ...ALL, search: "ash" });
		expect(trails?.section).toMatchObject({ count: 1, total: 3 });
		expect(isBookFiltered({ ...ALL, sort: "name" })).toBe(false);
	});

	test("kept weapons follow the search and their own section", () => {
		const knife = [item("Robot Knife", "Rare", { owned: true })];
		const found = (query: Partial<BookQuery>) =>
			bookWeapons(knife, { ...ALL, ...query }).length;
		expect(found({ search: "knife" })).toBe(1);
		expect(found({ section: WEAPONS_SECTION })).toBe(1);
		expect(found({ section: "hats" })).toBe(0);
		expect(found({ state: "missing" })).toBe(0);
	});

	test("counts its rarities, rarest first", () => {
		expect(bookQualities(SECTIONS)).toEqual([
			{ count: 1, value: "Legendary" },
			{ count: 2, value: "Rare" },
			{ count: 1, value: "Common" },
		]);
	});
});

test("a link to one item opens the whole book, not the kept filters", () => {
	const link = new URLSearchParams("item=6b17c15cc0fdef37b62cd290");
	expect(BOOK_LISTS.book.fromLink(link)).toEqual({});
	expect(BOOK_LISTS.checklist.key).toBe("collection-checklist");
});

test("a filter of your own book does not follow you to a profile (#3638)", () => {
	const saved = new Map<string, string>();
	const store = {
		getItem: (key: string) => saved.get(key) ?? null,
		setItem: (key: string, value: string) => {
			saved.set(key, value);
		},
	};
	BOOK_LISTS.book.save({ quality: "Rare", state: "missing" }, store);
	expect(PROFILE_BOOK_LISTS.book.read(store)).toEqual({});
	PROFILE_BOOK_LISTS.book.save({ quality: "Rare", sort: "name" }, store);
	expect(PROFILE_BOOK_LISTS.book.read(store)).toEqual({ sort: "name" });
	expect(BOOK_LISTS.book.read(store)).toEqual({
		quality: "Rare",
		state: "missing",
	});
});
