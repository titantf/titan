import { describe, expect, test } from "bun:test";

import type { MapSummary } from "./maps";
import { MAP_ROW_SIZE, MAP_ROWS } from "./maps-limits";
import {
	filterMapList,
	mapModeCounts,
	mapRowItems,
	matchesMapSearch,
	sortMapList,
	titleFromBsp,
	typedTitleFirst,
} from "./maps-list";

function map(
	name: string,
	patch: Partial<MapSummary> & {
		seconds?: number;
		stars?: [number, number];
	} = {}
): MapSummary {
	const { seconds = 0, stars = [0, 0], ...rest } = patch;
	return {
		addedAt: null,
		cover: null,
		creators: [],
		last30: { peakPlayers: 0, secondsPlayed: seconds, uniquePlayers: 0 },
		mode: (name.split("_")[0] ?? "other") as MapSummary["mode"],
		name,
		playersNow: 0,
		rating: {
			average: stars[0],
			count: stars[1],
			distribution: [0, 0, 0, 0, 0],
		},
		rotationServers: 0,
		serversNow: 0,
		title: name.split("_")[1] ?? name,
		...rest,
	};
}

const badlands = map("cp_badlands", {
	addedAt: "2026-01-01T00:00:00Z",
	creators: [{ name: "Valve", profileUrl: null, steamId: null }],
	playersNow: 3,
	seconds: 9000,
	stars: [4.2, 50],
	title: "Badlands",
});
const lakeside = map("koth_lakeside", {
	addedAt: "2026-11-20T00:00:00Z",
	playersNow: 12,
	seconds: 3000,
	stars: [4.2, 90],
	title: "Lakeside",
});
const upward = map("pl_upward", { seconds: 9000, title: "Upward" });
const viaduct = map("koth_viaduct", {
	addedAt: "2026-06-01T00:00:00Z",
	stars: [4.8, 3],
	title: "Viaduct",
});
const all = [badlands, lakeside, upward, viaduct];

describe("titleFromBsp", () => {
	test("drops the mode prefix and version tags", () => {
		expect(titleFromBsp("cp_badlands")).toBe("Badlands");
		expect(titleFromBsp("koth_lakeside_final")).toBe("Lakeside");
		expect(titleFromBsp("pl_upward_rc2")).toBe("Upward");
		expect(titleFromBsp("mvm_ghost_town")).toBe("Ghost Town");
		expect(titleFromBsp("itemtest")).toBe("itemtest");
		expect(titleFromBsp("SlideRaceSunrise_v2")).toBe("SlideRaceSunrise");
	});

	test("an event map is a map of its own, with its own title", () => {
		expect(titleFromBsp("mvm_swirl_rc7")).toBe("Swirl");
		expect(titleFromBsp("mvm_swirl_event_rc8a")).toBe("Swirl Event");
	});
});

describe("search", () => {
	test("matches name, title and creators, every word", () => {
		expect(matchesMapSearch(badlands, "")).toBe(true);
		expect(matchesMapSearch(badlands, "cp_bad")).toBe(true);
		expect(matchesMapSearch(badlands, "valve lands")).toBe(true);
		expect(matchesMapSearch(badlands, "valve upward")).toBe(false);
	});

	test("finds a map by the name of an old version", () => {
		const swirl = {
			...map("mvm_swirl_rc7", { title: "Swirl" }),
			versions: [{ name: "mvm_swirl_rc7" }, { name: "mvm_swirl_rc1" }],
		};
		expect(matchesMapSearch(swirl, "swirl_rc1")).toBe(true);
		expect(matchesMapSearch(swirl, "swirl_rc2")).toBe(false);
	});

	test("the name of a mode finds every map of it", () => {
		const boss = map("vsh_maul", { title: "Maul" });
		const slender = map("slender_forest", { title: "Forest" });
		const mvm = map("mvm_decoy", { title: "Decoy" });
		const found = (q: string) =>
			filterMapList([...all, boss, slender, mvm], { mode: null, q });
		for (const q of ["Freak Fortress", "ff2", " saxton  hale "]) {
			expect(found(q)).toEqual([boss]);
		}
		expect(found("sf2")).toEqual([slender]);
		expect(found("mann vs machine")).toEqual([mvm]);
		expect(found("Mann vs. Machine")).toEqual([mvm]);
		expect(found("king of the hill")).toEqual([lakeside, viaduct]);
		expect(found("hill")).toEqual([]);
	});

	test("the title typed comes before longer ones, in the order they had", () => {
		const titles = (q: string) =>
			typedTitleFirst(
				[{ title: "Swirl Event" }, { title: "Lake" }, { title: "Swirl" }],
				q
			).map((m) => m.title);
		expect(titles(" SWIRL")).toEqual(["Swirl", "Swirl Event", "Lake"]);
		expect(titles("")).toEqual(["Swirl Event", "Lake", "Swirl"]);
	});

	test("filterMapList applies mode and search together", () => {
		expect(filterMapList(all, { mode: "koth", q: "" })).toEqual([
			lakeside,
			viaduct,
		]);
		expect(filterMapList(all, { mode: "koth", q: "via" })).toEqual([viaduct]);
		expect(filterMapList(all, { mode: null, q: "zzz" })).toEqual([]);
	});
});

describe("sortMapList", () => {
	const names = (list: MapSummary[]) => list.map((m) => m.title);

	test("most played, ties by players now then title", () => {
		expect(names(sortMapList(all, "played"))).toEqual([
			"Badlands",
			"Upward",
			"Lakeside",
			"Viaduct",
		]);
	});

	test("top rated puts few ratings after enough, more first on ties", () => {
		expect(names(sortMapList(all, "rating"))).toEqual([
			"Lakeside",
			"Badlands",
			"Viaduct",
			"Upward",
		]);
	});

	test("newest puts undated maps last", () => {
		expect(names(sortMapList(all, "newest"))).toEqual([
			"Lakeside",
			"Viaduct",
			"Badlands",
			"Upward",
		]);
	});

	test("players now and A to Z", () => {
		expect(names(sortMapList(all, "players"))[0]).toBe("Lakeside");
		expect(names(sortMapList(all, "name"))).toEqual([
			"Badlands",
			"Lakeside",
			"Upward",
			"Viaduct",
		]);
	});

	test("this week, all time and just updated use their own numbers", () => {
		const week = { ...lakeside, weekSeconds: 20 };
		const always = { ...viaduct, allTimeSeconds: 90, weekSeconds: 10 };
		const updated = { ...upward, updatedAt: "2026-12-24T00:00:00Z" };
		const list = [badlands, week, updated, always];
		expect(names(sortMapList(list, "week"))).toEqual([
			"Lakeside",
			"Viaduct",
			"Badlands",
			"Upward",
		]);
		expect(names(sortMapList(list, "alltime"))[0]).toBe("Viaduct");
		expect(names(sortMapList(list, "updated"))[0]).toBe("Upward");
	});

	test("does not change the input", () => {
		const copy = [...all];
		sortMapList(all, "name");
		expect(all).toEqual(copy);
	});
});

describe("mapRowItems", () => {
	const now = new Date("2026-12-27T00:00:00Z");
	const titles = (list: MapSummary[]) => list.map((m) => m.title);

	test("a row shows only maps its order says something about", () => {
		expect(titles(mapRowItems(all, "players", now))).toEqual([
			"Lakeside",
			"Badlands",
		]);
		expect(titles(mapRowItems(all, "rating", now))).toEqual([
			"Lakeside",
			"Badlands",
		]);
		expect(titles(mapRowItems(all, "newest", now))).toEqual([
			"Lakeside",
			"Viaduct",
			"Badlands",
		]);
		expect(mapRowItems(all, "week", now)).toEqual([]);
		expect(mapRowItems(all, "alltime", now)).toEqual([]);
		expect(mapRowItems(all, "updated", now)).toEqual([]);
	});

	test("a map updated long ago is not just updated", () => {
		const list = ["2026-12-21", "2026-09-01", "2020-07-03"].map((day, i) => ({
			...map(`slender_m${i}`, {}),
			updatedAt: `${day}T00:00:00Z`,
		}));
		expect(mapRowItems(list, "updated", now)).toEqual(list.slice(0, 1));
	});

	test("every row starts like the full list in its sort", () => {
		const list = Array.from({ length: 9 }, (_, i) => ({
			...map(`cp_m${i}`, {
				addedAt: `2026-12-0${1 + (i % 4)}T00:00:00Z`,
				playersNow: i % 3,
				seconds: i * 10,
				stars: [3 + (i % 2), i * 10],
			}),
			allTimeSeconds: 100 - i,
			updatedAt: i > 2 ? `2026-12-1${i}T00:00:00Z` : null,
			weekSeconds: i % 5,
		}));
		for (const row of MAP_ROWS) {
			const items = mapRowItems(list, row, now);
			expect(items.length).toBeGreaterThan(2);
			expect(items.length).toBeLessThanOrEqual(MAP_ROW_SIZE);
			expect(sortMapList(list, row).slice(0, items.length)).toEqual(items);
		}
	});
});

describe("mapModeCounts", () => {
	test("counts follow the search, not the mode", () => {
		expect(mapModeCounts(all, "")).toEqual([
			{ count: 1, mode: "cp" },
			{ count: 2, mode: "koth" },
			{ count: 1, mode: "pl" },
		]);
		expect(mapModeCounts(all, "lake")).toEqual([{ count: 1, mode: "koth" }]);
		expect(mapModeCounts(all, "king of the hill")).toEqual([
			{ count: 2, mode: "koth" },
		]);
	});
});
