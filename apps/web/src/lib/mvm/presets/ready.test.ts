import { describe, expect, test } from "bun:test";

import { hasTankPath, placeSpawn, spotsOf } from "../map-spots";
import {
	type Mission,
	newMission,
	newTank,
	newWaveSpawn,
	STOCK_MVM_MAPS,
	type WaveSpawn,
} from "../mission";
import { checkMission } from "../mission-checks";
import { exportPop } from "../pop-export";
import { importPop } from "../pop-import";
import { READY_ROBOTS } from "../robots";
import { waveTimeline } from "../wave-timeline";
import { addSquad, addWave } from "./pieces";
import { findReady, READY_SOURCE } from "./ready";
import { READY_PARTS } from "./ready-parts";
import { READY_WAVES, wavesFor } from "./ready-waves";

const TEMPLATE = /Template\s+"?(\w+)/g;
const STOCK = new Set(READY_ROBOTS.map(({ template }) => template));

const empty = (map = "mvm_decoy"): Mission => ({
	...newMission(),
	bases: [],
	map,
	waves: [],
});

/** The mission is sound, its robots are the game's, and it reads back. */
function expectSound(name: string, mission: Mission) {
	expect({ checks: checkMission(mission), name }).toEqual({ checks: [], name });
	const pop = exportPop(mission);
	const strange = [...pop.matchAll(TEMPLATE)]
		.map(([, template]) => template ?? "")
		.filter((template) => !STOCK.has(template));
	expect({ name, strange }).toEqual({ name, strange: [] });
	const again = importPop(pop, { map: mission.map });
	expect(again.ok && exportPop(again.mission)).toBe(pop);
}

/** Every squad of it comes, and the wave can be won. */
function expectWon(name: string, spawns: readonly WaveSpawn[]) {
	const { ends, rows } = waveTimeline({ spawns: [...spawns] });
	expect({ ends, name, never: rows.filter((row) => row.never) }).toEqual({
		ends: spawns.some(({ support }) => support === "off") ? "won" : "support",
		name,
		never: [],
	});
}

describe("ready-made parts", () => {
	test("each has its own id and title", () => {
		for (const list of [READY_PARTS, READY_WAVES]) {
			expect(new Set(list.map(({ id }) => id)).size).toBe(list.length);
			expect(new Set(list.map(({ title }) => title)).size).toBe(list.length);
		}
	});

	test("each goes into a wave without a problem, and comes", () => {
		const isMain = (spawn: WaveSpawn) => spawn.support === "off";
		const mains = READY_PARTS.map(({ spawn }) => spawn).filter(isMain);
		for (const { spawn, title } of READY_PARTS) {
			const target = newMission();
			const waves = target.waves.map((wave) => ({ ...wave, spawns: [] }));
			// A wave with only support squads would be won at once.
			const parts = isMain(spawn) ? [spawn] : [...mains.slice(0, 1), spawn];
			const mission = parts.reduce<Mission>(
				(into, part) =>
					addSquad(into, READY_SOURCE, part, waves[0]?.id ?? "").mission,
				{ ...target, bases: [], waves }
			);
			expect(mission.bases).toEqual([...READY_SOURCE.bases]);
			expectSound(title, mission);
			expectWon(title, mission.waves[0]?.spawns ?? []);
		}
	});

	test("each wave is sound, can be won and pays", () => {
		for (const { title, wave } of READY_WAVES) {
			const { mission } = addWave(empty(), READY_SOURCE, wave);
			expectSound(title, mission);
			expectWon(title, wave.spawns);
			expect(waveTimeline(wave).credits).toBeGreaterThan(500);
		}
	});

	test("are found by title, other words and difficulty", () => {
		const ids = (search: string, level: "all" | "expert" = "all") =>
			findReady(READY_PARTS, { level, search }).map(({ id }) => id);
		expect(ids("UBER train")).toEqual(["uber-train"]);
		expect(ids("backstab")).toEqual(["spies"]);
		expect(ids("tank expert")).toEqual(["final-tank"]);
		expect(ids("scout", "expert")).toEqual([]);
		expect(ids("")).toHaveLength(READY_PARTS.length);
	});
});

describe("the places of a map", () => {
	test("a tank and robots start where the map has them", () => {
		const tank: WaveSpawn = {
			...newWaveSpawn(),
			spawner: newTank(),
			where: [],
		};
		expect(placeSpawn(tank, "mvm_rottenburg").spawner).toMatchObject({
			startNode: "tank_path_a_10",
		});
		expect(placeSpawn(tank, "mvm_custom_b3")).toEqual(tank);
		expect(placeSpawn(tank, "mvm_bigrock")).toEqual(tank);
		expect(placeSpawn(newWaveSpawn(), "mvm_mannhattan").where).toEqual([
			"spawnbot_main0",
			"spawnbot_main1",
			"spawnbot_main2",
		]);
		const own = { ...newWaveSpawn(), where: ["flankers"] };
		expect(placeSpawn(own, "mvm_mannhattan")).toEqual(own);
	});

	test("every map of the game has a place for robots", () => {
		for (const map of STOCK_MVM_MAPS) {
			expect(spotsOf(map).robots.length).toBeGreaterThan(0);
		}
		expect(hasTankPath("mvm_mannhattan")).toBe(false);
		expect(wavesFor(false).length).toBeLessThan(READY_WAVES.length);
		expect(wavesFor(true)).toEqual(READY_WAVES);
	});
});
