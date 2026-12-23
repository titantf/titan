import { describe, expect, test } from "bun:test";

import {
	canIdleOn,
	idleDoubt,
	idleOptions,
	idlePick,
	idleRows,
	idleServerName,
	idleServers,
} from "./idle-mode";
import { mockServers } from "./mock-servers";
import type { Server } from "./types";

const [first, second] = mockServers as [Server, Server];
const locked: Server = {
	...second,
	serverId: "locked",
	state: second.state && { ...second.state, locked: true },
};
const offline: Server = { ...first, live: false, serverId: "offline" };

describe("Idle mode", () => {
	test("every live server without a password can be picked", () => {
		expect(canIdleOn(first)).toBe(true);
		expect(canIdleOn({ ...first, state: null })).toBe(true);
		expect(canIdleOn(locked)).toBe(false);
		expect(canIdleOn(offline)).toBe(false);
		expect(
			idleServers([first, locked, offline, second]).map((s) => s.serverId)
		).toEqual(["sea1", "sea2"]);
		expect(idleServers(undefined)).toEqual([]);
	});

	test("the picker names the server, its map and how full it is", () => {
		expect(idleOptions([first])).toEqual([
			{ label: "Titan SEA #1 — MvM", note: "Coal Town · 6/6", value: "sea1" },
		]);
		expect(idleOptions([{ ...first, state: null }])[0]?.label).toBe(
			"titan.tf SEA | MvM"
		);
	});

	test("the menu's rows have the name, map and players apart", () => {
		expect(idleRows([first])).toEqual([
			{
				id: "sea1",
				map: "Coal Town",
				name: "Titan SEA #1 — MvM",
				players: "6/6",
			},
		]);
		expect(idleRows([{ ...first, state: null }])).toEqual([
			{ id: "sea1", map: null, name: "titan.tf SEA | MvM", players: null },
		]);
	});

	test("says plainly what TF2 opened without", () => {
		expect(idleDoubt("plain", true)).toEqual({
			label: "Not in text mode",
			note: "TF2 opened without text mode, so you are not idling. Stop it and start Idle mode again.",
		});
		expect(idleDoubt("noServer", false)).toEqual({
			label: "Not on a server",
			note: "TF2 opened in text mode but without the server to join, so you are not idling. Close it and start Idle mode again.",
		});
		expect(idleDoubt("unknown", false)?.note).toEndWith(
			"If a normal game opened, close it and start Idle mode again."
		);
		for (const sure of ["running", "starting", null] as const) {
			expect(idleDoubt(sure, true)).toBeNull();
		}
	});

	test("offers the pick, else the last server, never one it can't join", () => {
		const servers = idleServers([first, second, locked]);
		expect(idlePick(servers, "sea2", "sea1")?.serverId).toBe("sea2");
		expect(idlePick(servers, null, "sea1")?.serverId).toBe("sea1");
		expect(idlePick(servers, null, "locked")).toBeNull();
		expect(idlePick(servers, "gone", undefined)).toBeNull();
		expect(idlePick([], null, "sea1")).toBeNull();
	});

	test("names the server it runs on", () => {
		expect(idleServerName(mockServers, "sea2")).toBe("Titan SEA #2 — Payload");
		expect(idleServerName(mockServers, undefined)).toBeNull();
		expect(idleServerName(undefined, "sea2")).toBeNull();
	});
});
