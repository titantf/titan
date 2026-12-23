import { describe, expect, test } from "bun:test";

import { toRows } from "../browser-model";
import { modeByKey } from "../modes";
import { ok, readings, server } from "../server-fixtures";
import type { ServerView } from "../types";
import {
	pickPlaylist,
	playingLabel,
	playlistKey,
	playlistLine,
	playlistName,
	playlistsOf,
} from "./playlist-model";

const rows = (servers: ServerView[]) =>
	toRows(servers, readings({ SG: ok(20) }));

const nameOf = (one: ServerView): string => {
	const [row] = rows([one]);
	if (!row) {
		throw new Error("no row");
	}
	return playlistName(row);
};

describe("playlistName", () => {
	test("drops the region tag and the copy number", () => {
		expect(nameOf(server(1, { name: "[HK] MvM x1000 #2" }))).toBe("MvM x1000");
	});
	test("Machine Attacks by its mode, whatever the server is called", () => {
		const ma = server(1, {
			map: "mvm_ma_ep1_3_v4",
			name: "titan #4",
			tags: ["machineattacks"],
		});
		expect(nameOf(ma)).toBe("Machine Attacks");
	});
	test("a server with no name falls back to its mode", () => {
		expect(nameOf(server(1, { map: "koth_harvest", name: "" }))).toBe(
			"King of the Hill"
		);
	});
});

describe("playlistsOf", () => {
	const list = playlistsOf(
		rows([
			server(1, { map: "mvm_coaltown", name: "MvM x1000 #1", people: 4 }),
			server(2, { map: "mvm_decoy", name: "MvM x1000 #2", people: 3 }),
			server(3, { map: "cp_dustbowl", name: "x1000", people: 9 }),
			server(4, { name: "x1000 #2", offline: true }),
			server(5, { map: "koth_harvest", name: "Chill" }),
		])
	);

	test("groups copies, leaves offline servers out, busiest first", () => {
		expect(list.map((p) => [p.name, p.players, p.servers])).toEqual([
			["x1000", 9, 1],
			["MvM x1000", 7, 2],
			["Chill", 0, 1],
		]);
	});

	test("a playlist named after a mode is that mode", () => {
		const [ma] = playlistsOf(
			rows([server(1, { map: "mvm_coaltown", name: "Machine Attacks" })])
		);
		expect(ma?.mode.key).toBe("machineattacks");
		expect(ma?.line).toContain("campaign");
	});

	test("keys are url-safe and stable", () => {
		expect(list.map((p) => p.key)).toEqual(["x1000", "mvm-x1000", "chill"]);
		expect(playlistKey("MvM x1000")).toBe("mvm-x1000");
	});

	test("the map on now comes from the lead server", () => {
		expect(list[0]?.now).toBe("Dustbowl");
		expect(list[0]?.next).toBeNull();
	});

	test("tags come only from live data", () => {
		const tagged = playlistsOf(
			rows([
				server(1, {
					dailyRaid: true,
					map: "mvm_coaltown",
					name: "MvM x1000",
					seeding: true,
				}),
			]),
			{ legend: "The Gatekeeper", raidMultiplier: 2 }
		);
		expect(tagged[0]?.tags.map((t) => t.label)).toEqual([
			"2X raid",
			"The Gatekeeper awake",
			"+50% XP",
		]);
		expect(list.every((p) => p.tags.length === 0)).toBe(true);
	});
});

describe("pickPlaylist", () => {
	const list = playlistsOf(
		rows([
			server(1, { name: "x1000", people: 9 }),
			server(2, { map: "mvm_decoy", name: "MvM x1000", people: 2 }),
		])
	);
	const mvmServer = list[1]?.rows[0]?.server.serverId ?? null;

	test("your pick while it is up", () => {
		expect(pickPlaylist(list, "mvm-x1000", null)?.name).toBe("MvM x1000");
	});
	test("else where you are in game, else the busiest", () => {
		expect(pickPlaylist(list, "gone", mvmServer)?.name).toBe("MvM x1000");
		expect(pickPlaylist(list, null, null)?.name).toBe("x1000");
		expect(pickPlaylist([], null, null)).toBeNull();
	});
});

test("lines and labels", () => {
	expect(playlistLine(modeByKey("mvm"), "MvM x1000")).toContain("times 1000");
	expect(playlistLine(modeByKey("koth"), "Chill")).toContain("control point");
	expect(playingLabel(0)).toBe("Nobody yet");
	expect(playingLabel(5)).toBe("5 playing");
});
