import { describe, expect, test } from "bun:test";

import type { AutoRun } from "./game-run";
import {
	AUTO,
	autoLines,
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
/** 10 seats, the last one kept for Titan+ and staff. */
const seats = (players: number, connecting = 0): Server => ({
	...second,
	serverId: "seats",
	state: second.state && {
		...second.state,
		connecting,
		players,
		reserved: 1,
		slots: 10,
	},
});
const auto: AutoRun = {
	boost: {
		activePlayers: 1,
		endsAtPlayers: 12,
		percent: 40,
		xpLeftToday: 3000,
	},
	reason: "helping",
	server: { id: "sea3", name: "Titan SEA #3 — MvM" },
};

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

	test("the picker has Auto, then each server, its map and how full it is", () => {
		expect(idleOptions([first], true)).toEqual([
			{
				disabled: false,
				label: "Auto",
				note: "Goes where players are needed, for extra XP",
				value: AUTO,
			},
			{
				disabled: true,
				label: "Titan SEA #1 — MvM",
				note: "Coal Town · 6/6 · Full",
				value: "sea1",
			},
		]);
		// TF2 that is open may be on the full server already.
		expect(idleOptions([first], true, true)[1]?.disabled).toBe(false);
		expect(idleOptions([second], true)[1]?.disabled).toBe(false);
		const [signedOut, unnamed] = idleOptions(
			[{ ...first, state: null }],
			false
		);
		expect(signedOut).toMatchObject({
			disabled: true,
			note: "Sign in to use it",
		});
		expect(unnamed?.label).toBe("titan.tf SEA | MvM");
	});

	test("the menu's rows have the name, map and players apart", () => {
		expect(idleRows([first])).toEqual([
			{
				full: "Full",
				id: "sea1",
				map: "Coal Town",
				name: "Titan SEA #1 — MvM",
				players: "6/6",
			},
		]);
		expect(idleRows([{ ...first, state: null }])).toEqual([
			{
				full: null,
				id: "sea1",
				map: null,
				name: "titan.tf SEA | MvM",
				players: null,
			},
		]);
	});

	test("only Titan+ and staff can pick a server with only their seats left", () => {
		const full = (server: Server, plus: boolean) =>
			idleRows([server], false, plus)[0]?.full;
		expect(full(seats(8), false)).toBeNull();
		expect(full(seats(9), false)).toBe("Titan+ seats left");
		expect(full(seats(9), true)).toBeNull();
		expect(full(seats(10), true)).toBe("Full");
		expect(full(seats(10), false)).toBe("Full");
		// Players who are still loading hold their seats.
		expect(full(seats(8, 1), false)).toBe("Titan+ seats left");
		expect(full(seats(8, 1), true)).toBeNull();
		expect(full(seats(8, 2), true)).toBe("Full");
		// A server that doesn't say is open to everybody.
		expect(full({ ...second, state: null }, false)).toBeNull();
		// Unknown whether it is a member: never shut out.
		expect(idleRows([seats(9)])[0]?.full).toBeNull();
		// TF2 that is open may be there already, in one of the seats.
		expect(idleRows([seats(9)], true, false)[0]?.full).toBeNull();

		expect(idleOptions([seats(9)], true, false, false)[1]).toMatchObject({
			disabled: true,
			note: "Upward · 9/10 · Titan+ seats left",
		});
		expect(idleOptions([seats(9)], true, false, true)[1]).toMatchObject({
			disabled: false,
			note: "Upward · 9/10",
		});
		const pick = (open: boolean, plus: boolean) =>
			idlePick([seats(9)], null, "seats", true, open, plus);
		expect(pick(false, false)).toBeNull();
		expect(pick(false, true)).toBe("seats");
		expect(pick(true, false)).toBe("seats");
	});

	test("says plainly what TF2 opened without", () => {
		expect(idleDoubt("noServer", true)).toEqual({
			label: "Not on a server",
			note: "TF2 opened without the server to join, so you are not idling. Try again, or pick another server.",
			retry: true,
		});
		expect(idleDoubt("noServer", false)?.note).toEndWith(
			"Close it and start Idle mode again."
		);
		expect(idleDoubt("unknown", false)?.note).toEndWith(
			"If a normal game opened, close it and start Idle mode again."
		);
		for (const sure of ["running", "starting", "joining", null] as const) {
			expect(idleDoubt(sure, true)).toBeNull();
		}
	});

	test("says why a server wasn't joined, and when to try again", () => {
		const note = (server?: Server) => idleDoubt("notJoined", true, server);
		expect(note(first)?.note).toEndWith(
			"The server is full now. Pick another one."
		);
		expect(idleDoubt("notJoined", true, seats(9), false)?.note).toEndWith(
			"Only Titan+ seats are left there now. Pick another one."
		);
		expect(idleDoubt("notJoined", true, seats(9), true)?.note).toEndWith(
			"Try again, or pick another server."
		);
		expect(note(offline)?.note).toContain("The server is offline now.");
		expect(note(locked)?.note).toContain("The server has a password now.");
		for (const open of [note(second), note(), idleDoubt("left", true)]) {
			expect(open?.note).toEndWith("Try again, or pick another server.");
			expect(open?.retry).toBe(true);
		}
		// Steam hasn't opened TF2, so a start works anywhere.
		expect(idleDoubt("late", false)?.retry).toBe(true);
		// Elsewhere than on Windows a TF2 that is open can't be taken over.
		expect(idleDoubt("notJoined", false)).toMatchObject({ retry: false });
		expect(idleDoubt("unknown", true)?.retry).toBe(false);
	});

	test("offers the pick, else the last server, never one it can't join", () => {
		const servers = idleServers([first, second, locked]);
		expect(idlePick(servers, "sea2", "sea1", true)).toBe("sea2");
		expect(idlePick(servers, null, "sea2", true)).toBe("sea2");
		// Full, unless TF2 is open and may be there already.
		expect(idlePick(servers, "sea1", "sea2", true)).toBe("sea2");
		expect(idlePick(servers, null, "sea1", true)).toBeNull();
		expect(idlePick(servers, null, "sea1", true, true)).toBe("sea1");
		expect(idlePick(servers, null, "locked", true)).toBeNull();
		expect(idlePick(servers, "gone", undefined, true)).toBeNull();
		expect(idlePick([], null, "sea1", true)).toBeNull();
	});

	test("offers Auto only while signed in and with a server to join", () => {
		const servers = idleServers([first, second]);
		expect(idlePick(servers, AUTO, "sea1", true)).toBe(AUTO);
		expect(idlePick(servers, null, AUTO, true)).toBe(AUTO);
		expect(idlePick(servers, "sea2", AUTO, true)).toBe("sea2");
		expect(idlePick(servers, AUTO, "sea2", false)).toBe("sea2");
		expect(idlePick([], AUTO, undefined, true)).toBeNull();
	});

	test("Auto says what the server gives and why the player is there", () => {
		expect(autoLines(auto)).toEqual([
			"+40% Time Played XP until 12 people play here (1 now).",
			"This server still needs players.",
		]);
		const { boost } = auto;
		expect(
			autoLines({ ...auto, boost: boost && { ...boost, percent: 0 } })[0]
		).toBe("You got all of today's extra XP.");
		expect(autoLines({ ...auto, boost: null, reason: "offline" })).toEqual([
			"Titan can't be reached. Auto asks again in a minute.",
		]);
		// titan.tf answered, but TF2 could not go there: the XP here goes on.
		expect(autoLines({ ...auto, reason: "notMoved" })).toEqual([
			"+40% Time Played XP until 12 people play here (1 now).",
			"TF2 couldn't be moved. Auto tries again in a minute.",
		]);
	});

	test("names the server it runs on", () => {
		expect(idleServerName(mockServers, "sea2", null)).toBe(
			"Titan SEA #2 — Payload"
		);
		expect(idleServerName(mockServers, undefined, null)).toBeNull();
		expect(idleServerName(undefined, "sea2", null)).toBeNull();
		expect(idleServerName(undefined, AUTO, auto)).toBe("Titan SEA #3 — MvM");
	});
});
