import { describe, expect, test } from "bun:test";

import type { MapSummary } from "./maps";
import {
	filterMapList,
	mapModeCounts,
	matchesMapSearch,
	sortMapList,
	titleFromBsp,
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
	});
});

describe("search", () => {
	test("matches name, title and creators, every word", () => {
		expect(matchesMapSearch(badlands, "")).toBe(true);
		expect(matchesMapSearch(badlands, "cp_bad")).toBe(true);
		expect(matchesMapSearch(badlands, "valve lands")).toBe(true);
		expect(matchesMapSearch(badlands, "valve upward")).toBe(false);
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

	test("top rated puts unrated last and more votes first on ties", () => {
		expect(names(sortMapList(all, "rating"))).toEqual([
			"Viaduct",
			"Lakeside",
			"Badlands",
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

	test("does not change the input", () => {
		const copy = [...all];
		sortMapList(all, "name");
		expect(all).toEqual(copy);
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
	});
});
