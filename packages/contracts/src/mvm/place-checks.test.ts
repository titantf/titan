import { describe, expect, test } from "bun:test";

import { withFix } from "./check-fix";
import { MAP_SPAWNS } from "./map-spawns";
import {
	type Mission,
	newMission,
	newWave,
	newWaveSpawn,
	type WaveSpawn,
} from "./mission";
import { namesOn, spawnPointChecks } from "./place-checks";

const GIZA = "mvm_giza_b7";

const withSquad = (
	patch: Partial<WaveSpawn>,
	more: Partial<Mission> = {}
): Mission => ({
	...newMission(),
	map: GIZA,
	waves: [{ ...newWave(), spawns: [{ ...newWaveSpawn(), ...patch }] }],
	...more,
});

const checksOf = (mission: Mission) =>
	spawnPointChecks(mission, namesOn(mission.map, MAP_SPAWNS));

describe("a squad none of whose spawn points is on the map", () => {
	test("is an error, and one tap puts a point of the map in", () => {
		const mission = withSquad({});
		const [check, ...more] = checksOf(mission);
		expect(more).toEqual([]);
		expect(check).toMatchObject({
			detail:
				"mvm_giza_b7 has no spawn point spawnbot, so the squad never comes and the wave never ends",
			field: "where",
			fix: { label: "Use spawnbot_main_a_0" },
			level: "error",
		});
		if (check?.fix) {
			expect(checksOf(withFix(mission, check, check.fix))).toEqual([]);
		}
	});

	test("is told once for all of its points", () => {
		expect(
			checksOf(withSquad({ where: ["spawnbot", "spawnbot_left"] })).map(
				({ detail }) => detail
			)
		).toEqual([
			"mvm_giza_b7 has none of these spawn points, so the squad never comes and the wave never ends",
		]);
	});

	test("is a warning where the wave does not wait or another place can be", () => {
		const block = (key: string) => [{ key, value: [] }];
		for (const mission of [
			withSquad({ support: "unlimited" }),
			withSquad({ where: ["spawnbot", "spawnbot_main_a_0"] }),
			withSquad({ extra: [{ key: "Where", value: "" }] }),
			withSquad({ extra: [{ key: "Template", value: "T_Squad" }] }),
			withSquad({}, { extra: block("PointTemplates") }),
		]) {
			expect(checksOf(mission)).toMatchObject([
				{
					detail:
						"mvm_giza_b7 has no spawn point spawnbot, so nobody comes from there",
					level: "warning",
				},
			]);
		}
	});

	test("is not judged on a map that is not listed", () => {
		expect(checksOf(withSquad({}, { map: "mvm_not_listed" }))).toEqual([]);
	});
});
