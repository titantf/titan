import { describe, expect, test } from "bun:test";

import {
	compareMapVersions,
	groupMapVersions,
	splitMapVersion,
} from "./maps-versions";

const parts = (name: string) => {
	const { base, version } = splitMapVersion(name);
	return [base, version];
};

const map = (name: string, rotationServers = 0, serversNow = 0) => ({
	name,
	rotationServers,
	serversNow,
});

const states = (...maps: ReturnType<typeof map>[]) =>
	groupMapVersions(maps).map((family) =>
		family.map((row) => `${row.map.name} ${row.state}`)
	);

describe("splitMapVersion", () => {
	test("the version is the end of the name", () => {
		expect(parts("mvm_swirl_rc7")).toEqual(["mvm_swirl", "rc7"]);
		expect(parts("mvm_swirl_event_rc8a")).toEqual(["mvm_swirl_event", "rc8a"]);
		expect(parts("koth_lakeside_final")).toEqual(["koth_lakeside", "final"]);
		expect(parts("cp_steel_b2_a")).toEqual(["cp_steel", "b2_a"]);
		expect(parts("MVM_Strider_A7_fix")).toEqual(["mvm_strider", "a7_fix"]);
		expect(parts("SlideRaceSunrise_v2")).toEqual(["slideracesunrise", "v2"]);
	});

	test("the bare number after an episode's 3 is its version", () => {
		expect(parts("mvm_ma_ep1_3_1")).toEqual(["mvm_ma_ep1_3", "1"]);
		expect(parts("mvm_ma_ep1_3_v4")).toEqual(["mvm_ma_ep1_3", "v4"]);
		expect(parts("mvm_ma_ep12b1_3_v3")).toEqual(["mvm_ma_ep12b1_3", "v3"]);
		expect(parts("mvm_lmao_ep1_1")).toEqual(["mvm_lmao_ep1_1", ""]);
	});

	test("a name without one stays whole", () => {
		for (const name of [
			"itemtest",
			"cp_badlands",
			"ctf_2fort",
			"mvm_ma_ep7_3",
			"koth_harvest_event",
			"v2",
		]) {
			expect(parts(name)).toEqual([name, ""]);
		}
	});
});

describe("compareMapVersions", () => {
	test("alpha, beta, rc, release, v2, final, and a fix after its version", () => {
		const order = [
			"a3",
			"a12",
			"b1",
			"b1a",
			"b4",
			"rc1",
			"rc1_fix",
			"rc7",
			"rc10",
			"",
			"v2",
			"v2.1",
			"v10",
			"final",
			"final_2",
		];
		expect([...order].reverse().sort(compareMapVersions)).toEqual(order);
	});
});

describe("groupMapVersions", () => {
	test("the version in rotation is the current one, older ones are old", () => {
		expect(
			states(
				map("mvm_swirl_b2"),
				map("mvm_swirl_rc1"),
				map("mvm_swirl_rc7", 2),
				map("mvm_swirl_b4"),
				map("mvm_swirl_event_rc8a", 2)
			)
		).toEqual([
			[
				"mvm_swirl_rc7 current",
				"mvm_swirl_rc1 old",
				"mvm_swirl_b4 old",
				"mvm_swirl_b2 old",
			],
			["mvm_swirl_event_rc8a current"],
		]);
	});

	test("the first Machine Attacks versions join the ones after them", () => {
		expect(states(map("mvm_ma_ep1_3_1"), map("mvm_ma_ep1_3_v4", 3))).toEqual([
			["mvm_ma_ep1_3_v4 current", "mvm_ma_ep1_3_1 old"],
		]);
	});

	test("a version our servers do not play yet is newer, not old", () => {
		expect(
			states(map("pl_lake_b1"), map("pl_lake_b2", 1), map("pl_lake_b3"))
		).toEqual([["pl_lake_b2 current", "pl_lake_b3 newer", "pl_lake_b1 old"]]);
	});

	test("without a rotation: the one running now, else the newest", () => {
		expect(states(map("pl_lake_b1", 0, 1), map("pl_lake_b2"))).toEqual([
			["pl_lake_b1 current", "pl_lake_b2 newer"],
		]);
		expect(states(map("pl_lake_b9"), map("pl_lake_b10"))).toEqual([
			["pl_lake_b10 current", "pl_lake_b9 old"],
		]);
	});
});
