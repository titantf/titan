import { describe, expect, test } from "bun:test";

import { POOL_MISSIONS } from "../map-pools/catalog";
import { countWaves, describeMission, missionOf } from "./mission";

const POP = `// Wave { }
WaveSchedule
{
	Templates { Wave { } }
	"Wave" { Description "a // b" }
	wave
	{
		WaveSpawn { }
	}
}`;

describe("describeMission", () => {
	test("says the same as the list of the missions in game/", () => {
		for (const [map, missions] of Object.entries(POOL_MISSIONS)) {
			// Valve's own (0 waves) have names from the game itself.
			for (const { label, name, tier } of missions.filter((m) => m.waves > 0)) {
				expect({ name, ...describeMission(map, name) }).toEqual({
					label,
					name,
					tier,
				});
			}
		}
	});
});

describe("countWaves", () => {
	test("counts the waves of the mission, not those in comments or deeper", () => {
		expect(countWaves(POP)).toBe(2);
		expect(countWaves("")).toBe(0);
	});
});

describe("missionOf", () => {
	test("is ready for the mission pools", () => {
		expect(
			missionOf("mvm_newmap_b1", "mvm_newmap_b1_adv_night_shift", POP)
		).toEqual({
			label: "Night Shift",
			makerId: null,
			map: "mvm_newmap_b1",
			name: "mvm_newmap_b1_adv_night_shift",
			needsRafmod: false,
			popfile: POP,
			source: "upload",
			submissionId: null,
			tier: "advanced",
			waves: 2,
		});
	});

	test("knows a mission that needs rafmod by its text", () => {
		const text = `// needs rafmod\n${POP}`;
		expect(missionOf("mvm_a", "mvm_a_x", text).needsRafmod).toBe(true);
	});

	test("knows one by its keys, also when the text does not say it", () => {
		const text = POP.replace("Templates", 'CustomUpgradesFile "a.txt"\n$&');
		expect(missionOf("mvm_a", "mvm_a_x", text).needsRafmod).toBe(true);
		expect(missionOf("mvm_a", "mvm_a_x", "no mission").needsRafmod).toBe(false);
	});
});
