import { describe, expect, test } from "bun:test";

import type {
	ListedMission,
	MissionPoolContent,
	MissionPoolEntry,
} from "@hype/contracts/staff-mission-pools";

import {
	addMissions,
	changeEntries,
	draftChanges,
	draftProblem,
	entriesToCopy,
	groupByMap,
	missionRows,
	missionsToAdd,
	moveInMap,
	removeEntries,
} from "./mission-draft";

const entry = (
	mission: string,
	patch: Partial<MissionPoolEntry> = {}
): MissionPoolEntry => ({
	map: mission.slice(0, "mvm_x".length),
	mission,
	on: true,
	weight: 1,
	...patch,
});
const listed = (name: string, label = name): ListedMission => ({
	label,
	maker: null,
	makerId: null,
	map: name.slice(0, "mvm_x".length),
	name,
	needsRafmod: false,
	sha256: null,
	source: "stock",
	tier: "normal",
	waves: 6,
});
const names = (entries: readonly MissionPoolEntry[]) =>
	entries.map((e) => e.mission).join(" ");

/** Two maps, mixed. */
const MIXED = ["mvm_x_1", "mvm_y_1", "mvm_x_2", "mvm_y_2", "mvm_x_3"].map(
	(name) => entry(name)
);
const draft = (
	patch: Partial<MissionPoolContent> = {}
): MissionPoolContent => ({
	description: "",
	entries: MIXED,
	name: "All servers",
	...patch,
});

describe("mission pool draft", () => {
	test("sends only what changed", () => {
		expect(draftChanges(draft(), draft())).toEqual({});
		expect(draftChanges(draft({ name: " All servers " }), draft())).toEqual({});
		expect(draftChanges(draft({ name: "MvM" }), draft())).toEqual({
			name: "MvM",
		});
		const entries = changeEntries(MIXED, new Set(["mvm_x_2"]), { weight: 3 });
		expect(draftChanges(draft({ entries }), draft())).toEqual({ entries });
	});

	test("a change that is taken back is no change", () => {
		const key = new Set(["mvm_y_1"]);
		const off = changeEntries(MIXED, key, { on: false });
		const back = changeEntries(off, key, { on: true });
		expect(draftChanges(draft({ entries: back }), draft())).toEqual({});
	});

	test("changes and removes many at once, whatever the case", () => {
		const mixedCase = [entry("mvm_x_One"), entry("mvm_x_two")];
		const keys = new Set(["mvm_x_one"]);
		expect(
			changeEntries(mixedCase, keys, { on: false }).map((e) => e.on)
		).toEqual([false, true]);
		expect(names(removeEntries(mixedCase, keys))).toBe("mvm_x_two");
	});

	test("adds a mission once, on and as often as any other", () => {
		const next = addMissions(MIXED, [
			listed("MVM_X_1"),
			listed("mvm_z_1"),
			listed("mvm_z_1"),
		]);
		expect(next).toHaveLength(MIXED.length + 1);
		expect(next.at(-1)).toEqual(entry("mvm_z_1"));
	});

	test("moves a mission among those of its map only", () => {
		expect(names(moveInMap(MIXED, "mvm_x_3", 0))).toBe(
			"mvm_x_3 mvm_y_1 mvm_x_1 mvm_y_2 mvm_x_2"
		);
		expect(names(moveInMap(MIXED, "mvm_x_1", 99))).toBe(
			"mvm_x_2 mvm_y_1 mvm_x_3 mvm_y_2 mvm_x_1"
		);
		expect(moveInMap(MIXED, "mvm_q_1", 0)).toEqual(MIXED);
	});

	test("groups by map, A to Z, and knows what left the list", () => {
		const rows = missionRows(
			[entry("mvm_y_1"), entry("mvm_x_1"), entry("mvm_y_2")],
			[listed("mvm_y_1"), listed("MVM_X_1")]
		);
		const groups = groupByMap(rows);
		expect(groups.map((g) => [g.map, g.rows.length])).toEqual([
			["mvm_x", 1],
			["mvm_y", 2],
		]);
		expect(rows.map((row) => row.mission !== null)).toEqual([
			true,
			true,
			false,
		]);
	});

	test("offers only missions that are not in the pool", () => {
		const missions = [
			listed("mvm_z_b", "Beta"),
			listed("mvm_z_a", "Alpha"),
			listed("mvm_X_1"),
		];
		expect(missionsToAdd(missions, MIXED).map((m) => m.label)).toEqual([
			"Alpha",
			"Beta",
		]);
	});

	test("a copy leaves out missions that are not on the list", () => {
		expect(names(entriesToCopy(MIXED, [listed("mvm_y_2")]))).toBe("mvm_y_2");
	});

	test("says why it cannot be saved", () => {
		expect(draftProblem(draft())).toBeNull();
		expect(draftProblem(draft({ name: "  " }))).toBe("Give the pool a name.");
		expect(draftProblem(draft({ entries: [...MIXED, entry("mvm_x_1")] }))).toBe(
			"mvm_x_1 is in the pool twice."
		);
	});
});
