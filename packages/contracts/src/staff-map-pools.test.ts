// The rules of map pools the web editor and the routes share: which names a
// server accepts, how a rotation file is read, and which lists can be saved.
import { describe, expect, test } from "bun:test";

import { HELD_MAPS } from "./held-maps";
import {
	flaggedMaps,
	isMvmMap,
	isPoolMap,
	isPoolMission,
	missionsOf,
	missionsOn,
	POOL_MAPS_MAX,
	type PoolMission,
	parseRotation,
	playedMaps,
	poolMapFlags,
	poolMapsProblem,
} from "./staff-map-pools";

const mission = (name: string): PoolMission => ({
	label: name,
	name,
	tier: "normal",
	waves: 6,
});

const MISSIONS = {
	mvm_alps: [mission("mvm_alps_easy"), mission("mvm_alps_exp_last_stand")],
};

describe("names", () => {
	test("a map is a plain file name", () => {
		for (const name of [
			"mvm_alps",
			"koth_harvest_final.v2",
			"_test",
			"2fort",
		]) {
			expect({ name, ok: isPoolMap(name) }).toEqual({ name, ok: true });
		}
		for (const name of [
			"",
			".hidden",
			"-flag",
			"a..b",
			"maps/mvm_alps",
			"..\\cfg",
			"mvm alps",
			"a;b",
			"a\nb",
			"x".repeat(64),
		]) {
			expect({ name, ok: isPoolMap(name) }).toEqual({ name, ok: false });
		}
	});

	test("a mission may have a space, but no path", () => {
		expect(isPoolMission("mvm_alps_int siege")).toBe(true);
		expect(isPoolMission("../mvm_alps")).toBe(false);
	});

	test("only mvm_ maps have missions", () => {
		expect(isMvmMap("MVM_Alps")).toBe(true);
		expect(isMvmMap("cp_mvm_alps")).toBe(false);
	});
});

describe("rotation file", () => {
	test("keeps the order, drops comments and repeats, reports bad lines", () => {
		expect(
			parseRotation(
				"// titan rotation\r\nmvm_alps\r\n\r\ncp_dustbowl // classic\nMVM_Alps\nnot a map\n  koth_x \n"
			)
		).toEqual({
			entries: [
				{ group: "", map: "mvm_alps" },
				{ group: "", map: "cp_dustbowl" },
				{ group: "", map: "koth_x" },
			],
			groups: 0,
			invalid: ["not a map"],
			maps: ["mvm_alps", "cp_dustbowl", "koth_x"],
			repeated: 1,
		});
		expect(parseRotation("")).toEqual({
			entries: [],
			groups: 0,
			invalid: [],
			maps: [],
			repeated: 0,
		});
	});
});

describe("missions", () => {
	test("are found whatever the case of the map", () => {
		expect(missionsOf({ missions: MISSIONS }, "MVM_Alps")).toHaveLength(2);
		expect(missionsOf({ missions: MISSIONS }, "mvm_other")).toEqual([]);
		expect(missionsOf({ missions: MISSIONS }, "constructor")).toEqual([]);
	});

	test("the ones still on", () => {
		expect(
			missionsOn(MISSIONS.mvm_alps, ["MVM_ALPS_EASY"]).map((m) => m.name)
		).toEqual(["mvm_alps_exp_last_stand"]);
	});
});

describe("what a map lacks", () => {
	const catalog = {
		missionCounts: { mvm_alps: 2, mvm_flat: 1 },
		noNav: ["mvm_flat", "mvm_new", "cp_dustbowl"],
	};
	const entry = (map: string, group = "") => ({ group, map, offMissions: [] });

	test("a mission and a nav file, whatever the case, on MvM maps only", () => {
		expect(poolMapFlags(catalog, "MVM_Alps")).toEqual([]);
		expect(poolMapFlags(catalog, "MVM_Flat")).toEqual(["nav"]);
		expect(poolMapFlags(catalog, "mvm_new")).toEqual(["mission", "nav"]);
		expect(poolMapFlags(catalog, "cp_dustbowl")).toEqual([]);
	});

	test("each map once, without the ones that were there before", () => {
		const maps = [
			entry("mvm_new", "A"),
			entry("mvm_alps"),
			entry("MVM_New", "B"),
			entry("mvm_flat"),
		];
		expect(flaggedMaps(catalog, maps)).toEqual([
			{ flags: ["mission", "nav"], map: "mvm_new" },
			{ flags: ["nav"], map: "mvm_flat" },
		]);
		expect(flaggedMaps(catalog, maps, [entry("MVM_FLAT")])).toEqual([
			{ flags: ["mission", "nav"], map: "mvm_new" },
		]);
		expect(flaggedMaps(catalog, maps, maps)).toEqual([]);
	});
});

describe("poolMapsProblem", () => {
	const entry = (map: string, offMissions: string[] = [], group = "") => ({
		group,
		map,
		offMissions,
	});

	test("null for a list that can be saved", () => {
		expect(poolMapsProblem([], MISSIONS)).toBeNull();
		expect(
			poolMapsProblem(
				[entry("mvm_alps", ["mvm_alps_easy"]), entry("cp_dustbowl")],
				MISSIONS
			)
		).toBeNull();
	});

	test("a map twice, a map without missions, too many maps, a bad name", () => {
		expect(
			poolMapsProblem([entry("mvm_alps"), entry("MVM_Alps")], MISSIONS)
		).toBe("MVM_Alps is in the pool twice");
		expect(
			poolMapsProblem(
				[entry("mvm_alps", ["mvm_alps_easy", "mvm_alps_exp_last_stand"])],
				MISSIONS
			)
		).toContain("Keep at least one mission on for mvm_alps");
		expect(
			poolMapsProblem(
				Array.from({ length: POOL_MAPS_MAX + 1 }, (_, n) => entry(`cp_${n}`)),
				MISSIONS
			)
		).toContain(String(POOL_MAPS_MAX));
		expect(poolMapsProblem([entry("../x")], MISSIONS)).toContain(
			"is not a map name"
		);
	});

	test("a map on hold, with the reason", () => {
		const held = { map: "mvm_test_held", reason: "it crashes the server" };
		HELD_MAPS.push(held);
		try {
			expect(
				poolMapsProblem([entry("cp_x"), entry("MVM_Test_Held")], MISSIONS)
			).toBe(
				"MVM_Test_Held: This map is on hold because it crashes the server"
			);
			expect(
				poolMapsProblem([{ ...entry("mvm_test_held"), off: true }], MISSIONS)
			).toBeNull();
		} finally {
			HELD_MAPS.splice(HELD_MAPS.indexOf(held), 1);
		}
	});

	test("the maps servers play: not off, nor in a category that is", () => {
		const maps = [
			entry("a", [], "On"),
			{ ...entry("b", [], "On"), off: true },
			entry("c", [], "Off"),
			entry("d"),
		];
		const categories = [{ name: "On" }, { name: "Off", off: true }];
		expect(playedMaps({ categories, maps }).map(({ map }) => map)).toEqual([
			"a",
			"d",
		]);
		expect(playedMaps({ maps: [entry("a"), entry("c")] })).toHaveLength(2);
	});

	test("groups: a map once per group, and names a server can write", () => {
		expect(
			poolMapsProblem(
				[entry("cp_x", [], "Classics"), entry("cp_x", [], "Control Points")],
				MISSIONS
			)
		).toBeNull();
		expect(
			poolMapsProblem(
				[entry("cp_x", [], "Classics"), entry("CP_X", [], "classics")],
				MISSIONS
			)
		).toBe("CP_X is in the group classics twice");
		for (const group of ["a{b", "King of the Hill/Payload"]) {
			expect(poolMapsProblem([entry("cp_x", [], group)], MISSIONS)).toContain(
				"is not a group name"
			);
		}
	});
});
