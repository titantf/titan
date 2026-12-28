/// <reference types="bun" />
// The list of the Weapondex (#4586): its address, search, filters and order.
import { expect, test } from "bun:test";
import { ROBOT_CLASSES, WEAPON_SLOTS } from "@hype/contracts/mvm/robot-loadout";
import { RANDOM_WEAPON_TIERS } from "@hype/contracts/random-weapons";
import type { WeaponDexCard } from "@hype/contracts/weapons/dex";

import {
	carriedQuery,
	DEX_SLOTS,
	DEX_TIERS,
	foundProgress,
	isWeapondexFiltered,
	matchesWeapon,
	NO_WEAPON_FILTERS,
	PICK_ROWS_MAX,
	parseWeaponFilters,
	pickRows,
	placeLines,
	WEAPON_CLASSES,
	type WeaponFilters,
	weaponCardsFor,
	weapondexHref,
} from "./dex-list";

const card = (
	id: number,
	name: string,
	more: Partial<WeaponDexCard> = {}
): WeaponDexCard => ({
	id,
	name,
	obtainable: true,
	places: [{ cls: "soldier", slot: "primary" }],
	robots: null,
	slug: name.toLowerCase(),
	sources: ["finds"],
	tiers: ["base", "mythic", "exotic"],
	...more,
});

const robots = (missions: number) => ({
	custom: 0,
	maps: 1,
	missions,
	robots: missions,
});

const SHOTGUN = card(9, "Shotgun", {
	places: [
		{ cls: "soldier", slot: "secondary" },
		{ cls: "pyro", slot: "secondary" },
		{ cls: "engineer", slot: "primary" },
	],
	robots: robots(3),
	sources: ["finds", "robots"],
});
const LAUNCHER = card(18, "Rocket Launcher");
const SWORD = card(327, "Claidheamh Mòr", {
	places: [{ cls: "demoman", slot: "melee" }],
	robots: robots(8),
	sources: ["robots"],
	tiers: ["base"],
});
const SAPPER = card(735, "Sapper", {
	obtainable: false,
	places: [{ cls: "spy", slot: "building" }],
	robots: robots(1),
	sources: [],
	tiers: [],
});
const CARDS = [SAPPER, SHOTGUN, LAUNCHER, SWORD];

const names = (
	filters: Partial<WeaponFilters>,
	known: Partial<Parameters<typeof weaponCardsFor>[2]> = {}
) =>
	weaponCardsFor(
		CARDS,
		{ ...NO_WEAPON_FILTERS, ...filters },
		{ carried: null, mine: null, ...known }
	).map(({ name }) => name);

test("the classes, slots and tiers are those of the contracts", () => {
	expect(WEAPON_CLASSES).toEqual(ROBOT_CLASSES);
	expect(DEX_SLOTS).toEqual(WEAPON_SLOTS);
	expect(DEX_TIERS).toEqual(RANDOM_WEAPON_TIERS);
});

test("an address and its filters say the same", () => {
	const href =
		"/weapons?class=pyro&found=no&map=a&mission=b&q=gun&robot=Giant+Pyro&slot=secondary&sort=missions&source=robots&tier=exotic";
	const params = Object.fromEntries(new URL(href, "https://x.y").searchParams);
	expect(weapondexHref(parseWeaponFilters(params))).toBe(href);
	expect(weapondexHref(NO_WEAPON_FILTERS)).toBe("/weapons");
});

test("unknown words in the address are left out", () => {
	expect(
		parseWeaponFilters({
			class: "civilian",
			found: "maybe",
			slot: "hat",
			sort: "x",
			source: "shop",
			tier: "gold",
		})
	).toEqual(NO_WEAPON_FILTERS);
	expect(parseWeaponFilters({ q: ["  rocket   launcher ", "b"] }).q).toBe(
		"rocket launcher"
	);
});

test("an order alone is no filter", () => {
	expect(isWeapondexFiltered({ ...NO_WEAPON_FILTERS, sort: "name" })).toBe(
		false
	);
	expect(isWeapondexFiltered({ ...NO_WEAPON_FILTERS, robot: "a" })).toBe(true);
	expect(isWeapondexFiltered({ ...NO_WEAPON_FILTERS, q: "a" })).toBe(true);
});

test("a search is words of the name or the number", () => {
	expect(names({ q: "LAUNCHER rock" })).toEqual(["Rocket Launcher"]);
	expect(names({ q: "mor" })).toEqual(["Claidheamh Mòr"]);
	for (const q of ["18", "018", "#018"]) {
		expect(names({ q })).toEqual(["Rocket Launcher"]);
	}
	expect(names({ q: "?" })).toEqual([]);
	expect(matchesWeapon({ id: 30_667, name: "C.A.P.P.E.R" }, "capper")).toBe(
		true
	);
});

test("a class and a slot are asked of the same place", () => {
	expect(names({ cls: "engineer" })).toEqual(["Shotgun"]);
	expect(names({ slot: "primary" })).toEqual(["Shotgun", "Rocket Launcher"]);
	expect(names({ cls: "soldier", slot: "primary" })).toEqual([
		"Rocket Launcher",
	]);
});

test("a tier and where it comes from", () => {
	expect(names({ tier: "exotic" })).toEqual(["Shotgun", "Rocket Launcher"]);
	expect(names({ source: "robots" })).toEqual(["Shotgun", "Claidheamh Mòr"]);
});

test("a map, mission or robot keeps what the server says", () => {
	expect(carriedQuery(NO_WEAPON_FILTERS)).toBeNull();
	expect(carriedQuery({ ...NO_WEAPON_FILTERS, map: "a" })).toEqual({
		map: "a",
		mission: null,
		robot: null,
	});
	expect(names({ map: "a" }, { carried: new Set([18, 735]) })).toEqual([
		"Rocket Launcher",
		"Sapper",
	]);
	expect(names({ map: "a" }, { carried: new Set() })).toEqual([]);
});

test("found needs the viewer's own weapons, and only counts real ones", () => {
	const mine = new Set([9, 735]);
	expect(names({ found: "yes" }, { mine })).toEqual(["Shotgun", "Sapper"]);
	expect(names({ found: "no" }, { mine })).toEqual([
		"Rocket Launcher",
		"Claidheamh Mòr",
	]);
	expect(names({ found: "yes" })).toHaveLength(CARDS.length);
	expect(foundProgress(CARDS, mine)).toEqual({ found: 1, total: 3 });
});

test("the three orders", () => {
	expect(names({})).toEqual([
		"Shotgun",
		"Rocket Launcher",
		"Claidheamh Mòr",
		"Sapper",
	]);
	expect(names({ sort: "name" })).toEqual([
		"Claidheamh Mòr",
		"Rocket Launcher",
		"Sapper",
		"Shotgun",
	]);
	expect(names({ sort: "missions" })).toEqual([
		"Claidheamh Mòr",
		"Shotgun",
		"Sapper",
		"Rocket Launcher",
	]);
});

test("a card says who carries it, slot by slot", () => {
	expect(placeLines(SHOTGUN.places)).toEqual([
		"Primary: Engineer",
		"Secondary: Soldier, Pyro",
	]);
	expect(
		placeLines(ROBOT_CLASSES.map((cls) => ({ cls, slot: "melee" })))
	).toEqual(["Melee: All classes"]);
});

test("a picker finds a row by its name and note, and says how many more", () => {
	const rows = [
		{ id: "1", name: "Doe's Drill", note: "Decoy" },
		{ id: "2", name: "Crash Course", note: "Coal Town" },
	];
	expect(pickRows(rows, "decoy").rows.map(({ id }) => id)).toEqual(["1"]);
	expect(pickRows(rows, "")).toEqual({ more: 0, rows });
	const many = Array.from({ length: PICK_ROWS_MAX + 5 }, (_, index) => ({
		id: String(index),
		name: `Mission ${index}`,
	}));
	expect(pickRows(many, "mission").more).toBe(5);
	expect(pickRows(many, "mission").rows).toHaveLength(PICK_ROWS_MAX);
});
