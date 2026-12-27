// bun test apps/server/src/services/stats/live-mission-names.test.ts
// The server list calls a mission what the records call it. A game server cuts
// the map from the popfile's name before it says what is on
// (`Server_GetMissionName` in titan-server/globals.sp).
import { expect, test } from "bun:test";
import { GameServerModel } from "@hype/db";

import { getServerViews } from "../servers/live";
import { seedLive } from "../servers/live-state/testing";
import { SHIPPED_MISSIONS } from "../servers/mission-pools/lookup";
import { liveMissionNames, missionNamed } from "./mission-records";
import { setupStatsDatabase } from "./stats.fixtures";

setupStatsDatabase();

const EP16B = "mvm_ma_ep16b_3_v6";

/** What a game server sends for a popfile: the name without its map. */
const sent = (map: string, popfile: string) =>
	popfile.toLowerCase().startsWith(`${map.toLowerCase()}_`)
		? popfile.slice(map.length + 1)
		: popfile;

test("every mission of the servers has the name of its records", async () => {
	const nameOf = await liveMissionNames();
	// A map's own mission in the game is sent as "", as no mission is.
	const missions = SHIPPED_MISSIONS.filter(
		({ map, name }) => map.toLowerCase() !== name.toLowerCase()
	);
	expect(missions.length).toBeGreaterThan(1000);
	const wrong: string[] = [];
	for (const { map, name } of missions) {
		// biome-ignore lint/performance/noAwaitInLoops: a kept list, no read each
		const { name: known } = await missionNamed({ map, popfile: name });
		const shown = nameOf(map, sent(map, name));
		if (shown !== known) {
			wrong.push(`${name}: ${shown}, not ${known}`);
		}
	}
	expect(wrong).toEqual([]);
});

test("names a player sees in the mission menu", async () => {
	const nameOf = await liveMissionNames();
	expect(nameOf(EP16B, "nor_default")).toBe("The Gray Arena");
	expect(nameOf("mvm_coaltown", "advanced2")).toBe("CPU Slaughter");
	expect(nameOf("mvm_rottenburg", "adv_30waves_hard_v5")).toBe(
		"30waves Hard V5"
	);
	// The whole name, as older plugins send it.
	expect(nameOf("mvm_coaltown", "mvm_coaltown_advanced2")).toBe(
		"CPU Slaughter"
	);
	// On no list: Attack on Teufort's own.
	expect(nameOf("cp_foundry", "int_turbulence_tumult")).toBe(
		"Turbulence Tumult"
	);
	expect(nameOf("mvm_decoy", "")).toBe("");
});

test("the server list shows it", async () => {
	const address = "sg.mission:27015";
	const server = await GameServerModel.create({
		address,
		alias: address,
		countryId: "SG",
		flagId: "sg",
		region: "SEA",
	});
	await seedLive(server._id, { map: EP16B, mission: "nor_default" });
	const { views } = await getServerViews();
	expect(views[0]?.state).toMatchObject({
		mission: "nor_default",
		missionName: "The Gray Arena",
	});
});
