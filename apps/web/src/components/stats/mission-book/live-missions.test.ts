/// <reference types="bun" />

import { expect, test } from "bun:test";

import { server } from "@/components/servers/server-fixtures";

import { liveMissions } from "./live-missions";

const MISSIONS = [
	{ id: "mvm_decoy_easy", map: "mvm_decoy" },
	{ id: "mvm_decoy_doom", map: "mvm_decoy" },
	{ id: "mvm_bigrock", map: "mvm_bigrock" },
	{ id: "mvm_coaltown", map: "mvm_coaltown" },
];

const liveOn = (map: string, mission: string, tags = ["mvm"]) => [
	...liveMissions(MISSIONS, [server(1, { map, mission, tags })]).keys(),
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
	const on = server(1, {
		map: id.slice(0, 31),
		mission: "adv_b",
		tags: ["mvm"],
	});
	expect(liveMissions([{ id, map }], [on]).get(id)?.id).toBe("1");
});
