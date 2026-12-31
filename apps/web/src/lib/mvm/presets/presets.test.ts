import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { join } from "node:path";

import { type KvNode, parseKv } from "../keyvalues";
import { newMission, newWaveSpawn, STOCK_MVM_MAPS } from "../mission";
import { checkMission } from "../mission-checks";
import { exportPop } from "../pop-export";
import { importPop } from "../pop-import";
import {
	ALL_PRESETS,
	PRESET_MISSIONS,
	presetFaces,
	presetGroups,
	ROBOT_FILES,
} from "./catalog";
import { readPresetFolder } from "./folder";
import {
	addSquad,
	addWave,
	fileRobots,
	fileSource,
	missionRobots,
	squadOf,
} from "./pieces";

/** The mission files are the game's, so they are only on the asset host and
 * on a computer that made them with tools/tf-assets/mvm_presets.py. CI reads
 * them from the host in .github/workflows/mvm-presets.yml. */
const FOLDER = join(process.env.TF2_ASSETS_DIR ?? "", "mvm");
const hasFiles = Boolean(process.env.TF2_ASSETS_DIR) && existsSync(FOLDER);

const errorsOf = (mission: Parameters<typeof checkMission>[0]) =>
	checkMission(mission).filter(({ level }) => level === "error");

/** A value as the game reads it: Heavy is short for Heavyweapons. */
const gameValue = (key: string, value: string) => {
	const text = value.trim().toLowerCase();
	return key === "class" && text === "heavy" ? "heavyweapons" : text;
};

/**
 * The blocks as the game reads them: the order between different keys does
 * not count, the order of the same key does, and a Templates block with
 * nothing in it is none. `anySquadOrder`: the order of a wave's squads neither.
 */
function meaning(nodes: readonly KvNode[], anySquadOrder: boolean): string {
	const keys = new Map<string, string[]>();
	for (const { key, value } of nodes) {
		const name = key.toLowerCase();
		if (name === "templates" && value.length === 0) {
			continue;
		}
		const text = Array.isArray(value)
			? `{${meaning(value, anySquadOrder)}}`
			: JSON.stringify(gameValue(name, value));
		keys.set(name, [...(keys.get(name) ?? []), text]);
	}
	return [...keys]
		.sort(([a], [b]) => (a < b ? -1 : 1))
		.map(([key, values]) => {
			const isFree = anySquadOrder && key === "wavespawn";
			return `${key} ${(isFree ? values.toSorted() : values).join(" ")}`;
		})
		.join("\n");
}

function read(pop: string, anySquadOrder = false) {
	const parsed = parseKv(pop);
	if (!parsed.ok) {
		throw new Error(parsed.error);
	}
	const { bases, nodes } = parsed.file;
	return JSON.stringify({ bases, meaning: meaning(nodes, anySquadOrder) });
}

describe("the list of Valve's missions", () => {
	test("has the 30 missions of the game on its 7 maps, each once", () => {
		expect(PRESET_MISSIONS).toHaveLength(30);
		expect(new Set(PRESET_MISSIONS.map(({ file }) => file)).size).toBe(30);
		const maps = presetGroups(ALL_PRESETS).map(({ map }) => map);
		expect(maps.toSorted()).toEqual([...STOCK_MVM_MAPS]);
	});

	test("says what each one sends", () => {
		for (const mission of PRESET_MISSIONS) {
			expect(mission.waves).toBeGreaterThan(0);
			expect(presetFaces(mission).map(({ look }) => look)).not.toContain(
				"unknown"
			);
		}
	});

	test("finds missions by name, map and difficulty", () => {
		const files = (query: Partial<typeof ALL_PRESETS>) =>
			presetGroups({ ...ALL_PRESETS, ...query }).flatMap(({ missions }) =>
				missions.map(({ file }) => file)
			);
		expect(files({ search: "doe's drill" })).toEqual(["mvm_decoy"]);
		expect(files({ search: "coal expert" })).toEqual(["mvm_coaltown_expert1"]);
		expect(files({ difficulty: "haunted" })).toEqual(["mvm_ghost_town"]);
		expect(files({ map: "mvm_rottenburg" })).toHaveLength(3);
		expect(files({ search: "no such mission" })).toEqual([]);
	});
});

const SOURCE = `#base robot_gatebot.pop
WaveSchedule
{
	Templates
	{
		T_Boss { Template T_Base Class Medic }
		T_Base { Health 5000 }
		T_Unused { Class Spy }
	}
	Wave
	{
		WaveSpawn
		{
			Name "late"
			WaitForAllDead "early"
			Where spawnbot
			Squad
			{
				TFBot { Template T_Boss }
				TFBot { Class Scout }
			}
		}
	}
}
`;

function source() {
	const result = importPop(SOURCE, { map: "mvm_decoy" });
	if (!result.ok) {
		throw new Error(result.error);
	}
	const [wave] = result.mission.waves;
	const [spawn] = wave?.spawns ?? [];
	if (!(wave && spawn)) {
		throw new Error("the sample has no squad");
	}
	return { mission: result.mission, spawn, wave };
}

const templateNames = (mission: { templates: KvNode[] }) =>
	mission.templates.map(({ key }) => key).toSorted();

describe("taking pieces out of a mission", () => {
	test("a wave brings the files and the templates its robots use", () => {
		const { mission, wave } = source();
		const target = newMission();
		const added = addWave(target, mission, wave);
		expect(added.mission.waves).toHaveLength(2);
		expect(added.mission.waves[1]?.id).toBe(added.id);
		expect(added.id).not.toBe(wave.id);
		expect(added.mission.bases).toEqual([...target.bases, "robot_gatebot.pop"]);
		expect(templateNames(added.mission)).toEqual(["T_Base", "T_Boss"]);
		const again = addWave(added.mission, mission, wave).mission;
		expect(again.bases).toEqual(added.mission.bases);
		expect(templateNames(again)).toEqual(["T_Base", "T_Boss"]);
	});

	test("a squad waits only for a squad its new wave has", () => {
		const { mission, spawn } = source();
		const target = newMission();
		const waveId = target.waves[0]?.id ?? "";
		const lone = addSquad(target, mission, spawn, waveId);
		expect(lone.mission.waves[0]?.spawns).toHaveLength(2);
		expect(lone.mission.waves[0]?.spawns[1]).toMatchObject({
			id: lone.id,
			name: "late",
			waitForAllDead: "",
		});
		const [first] = target.waves;
		if (!first) {
			throw new Error("a new mission has a wave");
		}
		const early = { ...newWaveSpawn(), name: "Early" };
		const met = addSquad(
			{ ...target, waves: [{ ...first, spawns: [early] }] },
			mission,
			spawn,
			waveId
		);
		expect(met.mission.waves[0]?.spawns[1]?.waitForAllDead).toBe("early");
	});

	test("lists each robot of a mission once", () => {
		const { mission, wave } = source();
		const twice = { ...mission, waves: [wave, wave] };
		expect(missionRobots(twice).map(({ face }) => face.look)).toEqual([
			"medic",
			"scout",
		]);
	});
});

/** The missions an export changes. By name: what they say is the game's, and
 * the log of a failed test is public. */
const changedByExport = (
	files: ReturnType<typeof readPresetFolder>["files"],
	anySquadOrder = false
): string[] =>
	files
		.filter(
			({ mission, pop }) =>
				read(exportPop(mission), anySquadOrder) !== read(pop, anySquadOrder)
		)
		.map(({ mission }) => mission.name);

describe.skipIf(!hasFiles)("every mission file of the game", () => {
	const { entries, files, names, robots } = hasFiles
		? readPresetFolder(FOLDER)
		: { entries: [], files: [], names: [], robots: [] };

	test("is in the list, which says what the files say", () => {
		expect([...PRESET_MISSIONS]).toEqual(entries);
		expect(names).toEqual(
			[...PRESET_MISSIONS, ...ROBOT_FILES].map(({ file }) => file).toSorted()
		);
	});

	test("opens without errors and exports the same mission", () => {
		for (const { mission } of files) {
			expect({ errors: errorsOf(mission), name: mission.name }).toEqual({
				errors: [],
				name: mission.name,
			});
			expect(mission.needsRafmod).toBe(false);
		}
		expect(changedByExport(files, true)).toEqual([]);
		// One squad there stands above one it waits for: it goes below it (#4962).
		expect(changedByExport(files)).toEqual(["mvm_ghost_town_666"]);
	});

	test("the robot files export the same robots", () => {
		for (const { mission } of robots) {
			expect(mission.templates.length).toBeGreaterThan(0);
		}
		expect(changedByExport(robots)).toEqual([]);
	});

	test("every template a mission names is in it or its robot files", () => {
		const known = new Map(
			robots.map(({ mission }) => [
				`${mission.name}.pop`,
				mission.templates.map(({ key }) => key.toLowerCase()),
			])
		);
		for (const { mission } of files) {
			const has = new Set([
				...mission.templates.map(({ key }) => key.toLowerCase()),
				...mission.bases.flatMap((base) => known.get(base) ?? []),
			]);
			const missing = missionRobots(mission).flatMap(({ robot }) =>
				robot.kind === "bot" &&
				robot.template &&
				!has.has(robot.template.toLowerCase())
					? [robot.template]
					: []
			);
			expect({ missing, name: mission.name }).toEqual({
				missing: [],
				name: mission.name,
			});
		}
	});

	test("every wave, squad and robot goes into another mission", () => {
		const target = newMission();
		const waveId = target.waves[0]?.id ?? "";
		for (const { mission } of files) {
			const spawns = mission.waves.flatMap((wave) => wave.spawns);
			for (const wave of mission.waves) {
				expect(errorsOf(addWave(target, mission, wave).mission)).toEqual([]);
			}
			for (const spawn of [
				...spawns,
				...missionRobots(mission).map(({ robot }) => squadOf(robot)),
			]) {
				const added = addSquad(target, mission, spawn, waveId);
				expect(errorsOf(added.mission)).toEqual([]);
			}
		}
		for (const [i, { mission }] of robots.entries()) {
			const file = ROBOT_FILES[i]?.file ?? "robot_standard";
			const list = fileRobots(mission.templates);
			expect(list).toHaveLength(mission.templates.length);
			for (const { face, robot } of list) {
				expect(face.look).not.toBe("unknown");
				const added = addSquad(
					target,
					fileSource(file),
					squadOf(robot),
					waveId
				);
				expect(added.mission.bases).toContain(`${file}.pop`);
				expect(errorsOf(added.mission)).toEqual([]);
			}
		}
	});
});
