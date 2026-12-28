/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type {
	BookMap,
	BookMine,
	BookMission,
} from "@hype/contracts/mission-book";

import { server } from "@/components/servers/server-fixtures";

import {
	type BookQuery,
	bookMaps,
	inState,
	isComplete,
	liveMissions,
	stateCounts,
} from "./book-model";

const mission = (
	id: string,
	mine?: Partial<BookMine>,
	over: Partial<BookMission> = {}
): BookMission => ({
	id,
	name: id,
	tier: "normal",
	waves: 7,
	...over,
	...(mine
		? { mine: { finished: true, paid: [], payable: 0, stars: 0, ...mine } }
		: {}),
});

const closeBy = (gap: number, stars = 4): Partial<BookMine> => ({
	next: {
		at: { extended: false, gap, seconds: 600, teamSize: 6, x1000: false },
		stars,
	},
	paid: [2, 3],
	payable: stars - 1,
	stars: stars - 1,
});

const FULL: Partial<BookMine> = { paid: [2, 3, 4, 5], payable: 5, stars: 5 };

const MAPS: BookMap[] = [
	{
		chest: { earned: false, left: 2 },
		map: "mvm_decoy",
		missions: [
			mission("mvm_decoy_easy", closeBy(90)),
			mission("mvm_decoy_doom", closeBy(4), { name: "Disk Deletion" }),
			mission("mvm_decoy_hard", FULL),
		],
	},
	{
		chest: { earned: false, left: 1 },
		map: "mvm_bigrock",
		missions: [
			mission("mvm_bigrock"),
			mission("mvm_bigrock_a", { finished: false }),
			mission("mvm_bigrock_old", FULL, { extra: "unused" }),
		],
	},
	{
		chest: { earned: true, left: 0 },
		map: "mvm_coaltown",
		missions: [mission("mvm_coaltown", FULL)],
	},
];

const NAMES = new Map([
	["mvm_bigrock", "Bigrock"],
	["mvm_coaltown", "Coal Town"],
	["mvm_decoy", "Decoy"],
]);
const show = (query: Partial<BookQuery>) =>
	bookMaps(
		MAPS,
		{ search: "", sort: "map", state: "", ...query },
		(map) => NAMES.get(map) ?? map
	);
const mapsOf = (query: Partial<BookQuery>) =>
	show(query).map(({ name }) => name);
const idsOf = (query: Partial<BookQuery>) =>
	show(query).flatMap(({ missions }) => missions.map(({ id }) => id));

describe("filters", () => {
	test("a mission that is not played misses everything", () => {
		const none = mission("a");
		expect(inState(none, "unfinished")).toBe(true);
		expect(inState(none, "stars")).toBe(true);
		expect(inState(none, "chests")).toBe(true);
		expect(inState(none, "complete")).toBe(false);
	});

	test("5 stars without every chest is not complete", () => {
		const late = mission("a", { ...FULL, paid: [2] });
		expect(isComplete(late)).toBe(false);
		expect(inState(late, "stars")).toBe(false);
		expect(inState(late, "chests")).toBe(true);
		expect(isComplete(mission("a", FULL))).toBe(true);
	});

	test("each filter counts what it shows, without the extra ones", () => {
		expect(stateCounts(MAPS)).toEqual([
			{ count: 2, value: "unfinished" },
			{ count: 4, value: "stars" },
			{ count: 4, value: "chests" },
			{ count: 2, value: "complete" },
		]);
		for (const { count, value } of stateCounts(MAPS)) {
			expect(idsOf({ state: value })).toHaveLength(count);
		}
		expect(idsOf({})).toHaveLength(7);
	});
});

describe("search", () => {
	test("a map shows all its missions", () => {
		expect(idsOf({ search: " coal town " })).toEqual(["mvm_coaltown"]);
		expect(idsOf({ search: "mvm bigrock" })).toHaveLength(3);
	});

	test("a mission shows alone, with the progress of its whole map", () => {
		const [found, ...rest] = show({ search: "disk" });
		expect(rest).toEqual([]);
		expect(found?.missions.map(({ id }) => id)).toEqual(["mvm_decoy_doom"]);
		expect(found?.totals.missions).toEqual({ done: 3, of: 3 });
		expect(show({ search: "nothing like it" })).toEqual([]);
	});
});

describe("sorting", () => {
	test("by name, by finished and by the map chest", () => {
		expect(mapsOf({})).toEqual(["Bigrock", "Coal Town", "Decoy"]);
		expect(mapsOf({ sort: "done" })).toEqual(["Decoy", "Coal Town", "Bigrock"]);
		expect(mapsOf({ sort: "chest" })).toEqual([
			"Bigrock",
			"Decoy",
			"Coal Town",
		]);
	});

	test("closest to the next star, inside a map too", () => {
		expect(mapsOf({ sort: "next" })).toEqual(["Decoy", "Bigrock", "Coal Town"]);
		expect(idsOf({ sort: "next" }).slice(0, 3)).toEqual([
			"mvm_decoy_doom",
			"mvm_decoy_easy",
			"mvm_decoy_hard",
		]);
	});
});

describe("played now", () => {
	const liveOn = (map: string, name: string, tags = ["mvm"]) => [
		...liveMissions(MAPS, [server(1, { map, mission: name, tags })]).keys(),
	];

	test("a full mission name, a short one and the map's own", () => {
		expect(liveOn("mvm_decoy", "mvm_decoy_doom")).toEqual(["mvm_decoy_doom"]);
		expect(liveOn("mvm_decoy", "doom")).toEqual(["mvm_decoy_doom"]);
		expect(liveOn("mvm_bigrock", "mvm_bigrock")).toEqual(["mvm_bigrock"]);
	});

	test("another map, no mission and no MvM server", () => {
		expect(liveOn("mvm_coaltown", "doom")).toEqual([]);
		expect(liveOn("mvm_decoy", "")).toEqual([]);
		expect(liveOn("mvm_decoy", "doom", [])).toEqual([]);
	});

	test("a map name the game cut off", () => {
		const map = "mvm_a_very_long_name_of_a_map_rc2";
		const id = `${map}_adv_b`;
		const maps: BookMap[] = [{ chest: null, map, missions: [mission(id)] }];
		const on = server(1, {
			map: id.slice(0, 31),
			mission: "adv_b",
			tags: ["mvm"],
		});
		expect(liveMissions(maps, [on]).get(id)?.id).toBe("1");
	});
});
