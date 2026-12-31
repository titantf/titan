// What stops a saved Mission Maker mission from going to review (#1490).
import { describe, expect, test } from "bun:test";

import { type Mission, newMission } from "@hype/contracts/mvm/mission";
import { exportPop } from "@hype/contracts/mvm/pop-export";

import { checkSaved } from "./prepare";

function send(name: string, patch: Partial<Mission> = {}) {
	const mission = { ...newMission(), ...patch };
	return checkSaved(name, {
		map: mission.map,
		needsRafmod: mission.needsRafmod,
		pop: exportPop(mission),
		schemaVersion: 1,
		waves: mission.waves.length,
	});
}

const messages = ({ checks }: ReturnType<typeof send>) =>
	checks.map(({ message }) => message);

describe("a saved mission", () => {
	test("goes in when nothing is wrong", () => {
		const { checks, frozen } = send("Night Shift");
		expect(checks).toEqual([]);
		expect(frozen?.missionName).toBe("mvm_decoy_night_shift");
	});

	test("may not have the file name of another map's mission (#4964)", () => {
		const sent = send("Event V1 Night");
		expect(sent.frozen).toBeNull();
		expect(messages(sent)).toEqual([
			"The servers would take mvm_decoy_event_v1_night.pop for a mission of mvm_decoy_event_v1. Give the mission another name.",
		]);
	});

	test("may not have a squad from a point the map does not have (#4959)", () => {
		const sent = send("Night Shift", { map: "mvm_giza_b7" });
		expect(sent.frozen).toBeNull();
		expect(messages(sent)).toEqual([
			"Wave 1, Spawn 1: mvm_giza_b7 has no spawn point spawnbot, so the squad never comes and the wave never ends",
		]);
	});

	test("may not have a template that starts from itself (#4958)", () => {
		const sent = send("Night Shift", {
			templates: [
				{ key: "T_One", value: [{ key: "Template", value: "T_One" }] },
			],
		});
		expect(sent.frozen).toBeNull();
		expect(messages(sent)).toEqual([
			"Mission settings: template T_One starts from itself, so the server would crash",
		]);
	});
});
