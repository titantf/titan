/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { MapShot } from "@hype/contracts/maps";

import { server as liveServer } from "@/components/servers/server-fixtures";
import type { ServerView } from "@/components/servers/types";

import {
	busiestHour,
	classRows,
	dailySeries,
	hasPlayStats,
	heroShots,
	hourSeries,
	knownOnMap,
	missionsMapOf,
	mvmServers,
	pickJoinServer,
	serversOnMap,
	serversRotating,
} from "./view-model";

const shot = (id: string, kind: MapShot["kind"]): MapShot => ({
	camera: null,
	height: 1080,
	id,
	kind,
	takenAt: "2026-12-01T00:00:00.000Z",
	tint: "#334455",
	url: `https://media.example/${id}.webp`,
	width: 1920,
});

describe("heroShots", () => {
	test("the order of the server, without the overview", () => {
		const out = heroShots([
			shot("u1", "upload"),
			shot("o", "overview"),
			shot("s1", "spectator"),
			shot("s2", "spectator"),
		]);
		expect(out.map((s) => s.id)).toEqual(["u1", "s1", "s2"]);
	});
});

const server = (
	id: string,
	players: number,
	bots: number,
	slots: number,
	live = true
): ServerView =>
	({
		connectUrl: `steam://connect/${id}`,
		serverId: id,
		state: live ? { bots, connecting: 0, players, slots } : null,
	}) as unknown as ServerView;

describe("pickJoinServer", () => {
	test("most humans, skipping full and dead servers", () => {
		const picked = pickJoinServer([
			server("a", 10, 0, 24),
			server("full", 24, 0, 24),
			server("b", 12, 8, 24),
			server("dead", 0, 0, 24, false),
		]);
		expect(picked?.serverId).toBe("b");
	});

	test("an empty server still beats nothing", () => {
		expect(pickJoinServer([server("e", 0, 0, 24)])?.serverId).toBe("e");
		expect(pickJoinServer([])).toBeNull();
		expect(pickJoinServer([server("full", 24, 0, 24)])).toBeNull();
	});

	test("a seat somebody is joining for is taken", () => {
		const filling = liveServer(1, { connecting: 2, people: 22, slots: 24 });
		const open = liveServer(2, { people: 3, slots: 24 });
		expect(pickJoinServer([filling, open])).toBe(open);
		expect(pickJoinServer([filling])).toBeNull();
	});

	test("a password server only when there is no other", () => {
		const locked = liveServer(1, { locked: true, people: 12, slots: 24 });
		const open = liveServer(2, { slots: 24 });
		expect(pickJoinServer([locked, open])).toBe(open);
		expect(pickJoinServer([open, locked])).toBe(open);
		expect(pickJoinServer([locked])).toBe(locked);
	});

	test("the last seats for Titan+ come after a seat for everybody", () => {
		const kept = liveServer(1, { people: 22, reserved: 2, slots: 24 });
		const open = liveServer(2, { people: 3, slots: 24 });
		expect(pickJoinServer([kept, open])).toBe(open);
		expect(pickJoinServer([kept])).toBe(kept);
	});
});

describe("serversOnMap", () => {
	const on = (id: string, map: string | null) =>
		({
			serverId: id,
			state: map === null ? null : { map },
		}) as unknown as ServerView;

	test("live servers running the map, whatever the case", () => {
		const picked = serversOnMap(
			[
				on("a", "koth_lakeside_final"),
				on("b", "KOTH_Lakeside_Final"),
				on("c", "cp_badlands"),
				on("d", "workshop/koth_lakeside_final.ugc12"),
				on("dead", null),
			],
			"koth_lakeside_final"
		);
		expect(picked.map((s) => s.serverId)).toEqual(["a", "b", "d"]);
	});

	test("nobody knows while the status check is stopped (#5412)", () => {
		const dead = [on("a", null)];
		const map = "cp_badlands";
		expect(knownOnMap({ servers: dead, statusKnown: false }, map)).toBeNull();
		expect(knownOnMap({ servers: dead, statusKnown: true }, map)).toEqual([]);
		expect(knownOnMap(null, map)).toBeNull();
	});
});

describe("missionsMapOf", () => {
	test("an MvM map, and one of another mode with missions", () => {
		const mapOf = (name: string, mode: "cp" | "mvm", hasMissions: boolean) =>
			missionsMapOf({ hasMissions, mode, name });
		expect(mapOf("mvm_decoy", "mvm", false)).toBe("mvm_decoy");
		expect(mapOf("cp_granary", "cp", true)).toBe("cp_granary");
		expect(mapOf("cp_steel", "cp", false)).toBeNull();
	});
});

describe("mvmServers", () => {
	const servers = [
		{ serverId: "a", tags: ["mvm"] },
		{ serverId: "b", tags: ["x1000"] },
	] as unknown as ServerView[];

	test("a map other modes play too keeps the MvM servers only", () => {
		const picked = mvmServers(servers, "ctf_turbine");
		expect(picked.map((s) => s.serverId)).toEqual(["a"]);
	});

	test("an MvM map keeps every server", () => {
		const picked = mvmServers(servers, "MVM_Decoy");
		expect(picked.map((s) => s.serverId)).toEqual(["a", "b"]);
	});
});

describe("serversRotating", () => {
	test("servers whose rotation has the map, in the list's order", () => {
		const servers = ["a", "b", "c"].map(
			(serverId) => ({ serverId }) as unknown as ServerView
		);
		const plays = (serverId: string, maps: string[]) => ({
			groups: [{ maps, name: null }],
			name: "Pool",
			serverId,
		});
		const picked = serversRotating(
			servers,
			[
				plays("c", ["gg_badworks_v18"]),
				plays("b", ["cp_badlands"]),
				plays("a", ["cp_badlands", "GG_Badworks_v18"]),
			],
			"gg_badworks_v18"
		);
		expect(picked.map((s) => s.serverId)).toEqual(["a", "c"]);
	});
});

describe("classRows", () => {
	test("nine classes in order, shares add up to 100", () => {
		const rows = classRows([
			{ class: "spy", deaths: 10, kills: 25, secondsPlayed: 300 },
			{ class: "scout", deaths: 0, kills: 4, secondsPlayed: 900 },
		]);
		expect(rows.map((r) => r.class)).toEqual([
			"scout",
			"soldier",
			"pyro",
			"demoman",
			"heavy",
			"engineer",
			"medic",
			"sniper",
			"spy",
		]);
		expect(rows[0]?.share).toBe(75);
		expect(rows[8]?.share).toBe(25);
		expect(rows[8]?.kd).toBe("2.50");
		expect(rows[1]).toMatchObject({ kills: 0, secondsPlayed: 0, share: 0 });
	});
});

describe("hours and days", () => {
	test("hourSeries has 24 UTC points", () => {
		const points = hourSeries([1.24, 0.04]);
		expect(points).toHaveLength(24);
		expect(points[0]).toEqual({
			key: "h0",
			label: "00:00 UTC",
			values: { players: 1.24 },
		});
		expect(points[1]?.values.players).toBe(0.04);
		expect(points[23]?.values.players).toBe(0);
	});

	test("hourSeries and busiestHour follow the viewer's zone", () => {
		const hours = Array.from({ length: 24 }, (_, h) => (h === 20 ? 18.5 : 2));
		const now = Date.UTC(2026, 11, 22);
		const points = hourSeries(hours, "Asia/Singapore", now);
		expect(points[0]).toMatchObject({ key: "h16", label: "00:00 SGT" });
		expect(points[4]).toMatchObject({ key: "h20", values: { players: 18.5 } });
		expect(busiestHour(hours, "Asia/Singapore", now)?.hour).toBe("04:00 SGT");
		expect(busiestHour(hours, "Asia/Kolkata", now)?.hour).toBe("01:30 IST");
		expect(busiestHour(hours, "America/New_York", now)?.hour).toBe("15:00 EST");
	});

	test("busiestHour", () => {
		const hours = Array.from({ length: 24 }, (_, h) => (h === 20 ? 18.5 : 2));
		expect(busiestHour(hours)).toEqual({ hour: "20:00 UTC", players: 18.5 });
		expect(busiestHour(Array.from({ length: 24 }, () => 0))).toBeNull();
	});

	test("dailySeries turns seconds into hours", () => {
		expect(
			dailySeries([
				{
					day: "2026-12-01",
					peakPlayers: 9,
					secondsPlayed: 5400,
					uniquePlayers: 4,
				},
			])
		).toEqual([
			{
				key: "2026-12-01",
				label: "Dec 1, 2026",
				values: { hours: 1.5, peak: 9 },
			},
		]);
	});

	test("hasPlayStats", () => {
		const totals = (rounds: number, secondsPlayed: number) => ({
			allTime: { rounds, secondsPlayed } as never,
		});
		expect(hasPlayStats(totals(0, 0))).toBe(false);
		expect(hasPlayStats(totals(3, 0))).toBe(true);
		expect(hasPlayStats(totals(0, 60))).toBe(true);
	});
});
