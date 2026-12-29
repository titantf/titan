// The seats kept for Titan+ in the hop list (#4819): titan-hop gets their
// number, and offers such a server only to members and staff.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { HopServer } from "@hype/game-contract";

import type { ServerView } from "../../servers/live";
import { toHopServer } from "./hop";

const ID = "1".padStart(24, "0");

function view(players: number, reserved: number): ServerView {
	return {
		address: "10.0.0.1:27015",
		alias: "",
		connectUrl: "",
		countryId: "HK",
		dailyRaid: false,
		featured: false,
		flagId: "hk",
		host: "",
		id: "1",
		lastHeartbeatAt: null,
		live: true,
		nodeId: "",
		pingUrl: "",
		players: [],
		playlist: null,
		region: "SEA",
		revision: 0,
		serverId: ID,
		state: {
			bots: 0,
			connecting: 0,
			currentWave: 0,
			gameVersion: "1",
			hostname: "MvM",
			hostnameRaw: "MvM",
			locked: false,
			map: "mvm_bigrock",
			mapName: "Big Rock",
			mapSince: null,
			mission: "",
			missionName: "",
			nextMap: null,
			pingId: ID,
			players,
			pluginVersion: "1",
			reserved,
			seeding: false,
			slots: 10,
			smVersion: "1.12",
			status: "In Round",
			totalWaves: 0,
		},
		tags: [],
		updatedAt: null,
	};
}

const plugin = (path: string) =>
	readFileSync(
		join(
			import.meta.dir,
			"../../../../../../game/tf/addons/sourcemod/scripting/titan-hop",
			path
		),
		"utf8"
	);

describe("seats kept for Titan+ in the hop list", () => {
	test("a row has the kept seats, and `free` counts them", () => {
		expect(HopServer.parse(toHopServer(view(9, 1), ""))).toMatchObject({
			free: 1,
			full: false,
			reserved: 1,
		});
	});

	test("a row from an older website still parses", () => {
		const { reserved, ...older } = toHopServer(view(9, 1), "");
		expect(reserved).toBe(1);
		expect(HopServer.parse(older)).toEqual(older);
	});

	test("the plugin reads them wherever it picks a server for a player", () => {
		expect(plugin("cache.sp")).toContain('"reserved"');
		for (const file of ["menu.sp", "afk_offer.sp"]) {
			expect(plugin(file)).toContain("Hop_IsJoinableFor(client, server)");
		}
		expect(plugin("advert.sp")).toContain("Slots_Open(");
	});
});
