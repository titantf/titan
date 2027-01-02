// Server hop list builder (pure): rows, recommendation order, advert pick,
// region and mode groups, mode titles; and the numbers the player docs and
// titan-hop quote. The HTTP side is hop.routes.test.ts.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { HOP_REFRESH_SECONDS, ServerHopResponse } from "@hype/game-contract";

import type { ServerView } from "../../servers/live";
import { buildHopList, numberTwins, toHopServer } from "./hop";
import { mapMode, OTHER_MODE, serverModes, tagTitle } from "./hop-modes";
import { HOP_PARTNERS, pickPartnerServer } from "./hop-partners";

const ADVERT_MINUTES_CVAR_RE =
	/CreateConVar\("titan_hop_advert_minutes", "(\d+)"/;

const LAN_ADDRESS_RE = /^10\.0\.0\.\d+:27015$/;

let counter = 0;

function view(
	over: Partial<ServerView> & {
		ping?: {
			bots?: number;
			connecting?: number;
			hostname?: string;
			locked?: boolean;
			map?: string;
			players?: number;
			reserved?: number;
			slots?: number;
		} | null;
	} = {}
): ServerView {
	counter += 1;
	const id = counter.toString(16).padStart(24, "0");
	const { ping: live = {}, ...rest } = over;
	const map = live?.map ?? "pl_upward";
	return {
		address: `10.0.0.${counter}:27015`,
		alias: "",
		connectUrl: "",
		countryId: "SG",
		dailyRaid: false,
		featured: false,
		flagId: "sg",
		host: "",
		id: String(counter),
		lastHeartbeatAt: null,
		live: live !== null,
		nodeId: "",
		pingUrl: "",
		players: [],
		playlist: null,
		region: "SEA",
		revision: 0,
		serverId: id,
		state:
			live === null
				? null
				: {
						bots: live.bots ?? 0,
						connecting: live.connecting ?? 0,
						currentWave: 0,
						gameVersion: "1",
						hostname: live.hostname ?? `Server ${counter}`,
						hostnameRaw: live.hostname ?? `Server ${counter}`,
						locked: live.locked ?? false,
						map,
						mapName: map.split("_").slice(1).join(" "),
						mapSince: null,
						mission: "",
						missionName: "",
						nextMap: null,
						pingId: id,
						players: live.players ?? 0,
						pluginVersion: "1",
						reserved: live.reserved ?? 0,
						seeding: false,
						slots: live.slots ?? 24,
						smVersion: "1.12",
						status: "In Round",
						totalWaves: 0,
					},
		tags: [],
		updatedAt: null,
		...rest,
	};
}

describe("hop rows", () => {
	test("free slots, full, offline name fallback, connect alias", () => {
		const full = toHopServer(
			view({ ping: { connecting: 2, players: 22, slots: 24 } }),
			""
		);
		expect(full).toMatchObject({ free: 0, full: true, online: true });
		const offline = toHopServer(
			view({ alias: "mvm.titan.tf:27015", ping: null }),
			""
		);
		expect(offline).toMatchObject({
			address: "mvm.titan.tf:27015",
			full: false,
			map: "",
			modes: [OTHER_MODE],
			online: false,
			players: 0,
			slots: 0,
		});
		expect(offline.name).toBe(`Server #${counter}`);
		const named = toHopServer(view({ alias: "Titan MvM", ping: null }), "");
		expect(named.name).toBe("Titan MvM");
		expect(named.address).toMatch(LAN_ADDRESS_RE);
		const long = toHopServer(view({ ping: { hostname: "x".repeat(90) } }), "");
		expect(long.name).toHaveLength(64);
	});

	test("modes: tags without box markers, map prefix fallback, Other", () => {
		expect(serverModes(["MvM", "HighPerformance", "mvm", "new"], "")).toEqual([
			"Mann vs. Machine",
		]);
		expect(serverModes(["machineattacks", "Novus"], "mvm_x")).toEqual([
			"Machine Attacks",
			"Novus MvM",
		]);
		expect(serverModes(["featured"], "koth_harvest")).toEqual([
			"King of the Hill",
		]);
		expect(serverModes([], "cp_dustbowl")).toEqual(["Control Points"]);
		expect(serverModes([], "itemtest")).toEqual([OTHER_MODE]);
		expect(tagTitle("zombie")).toBe("Zombie");
		expect(tagTitle("freakfortress")).toBe("Freak Fortress");
		expect(tagTitle("TrainSurf")).toBe("TrainSurf");
		expect(mapMode("_x")).toBeNull();
	});
});

describe("buildHopList", () => {
	test("caller flag, recommendation order, advert and groups", () => {
		const here = view({ ping: { players: 30, slots: 32 } });
		const euBusy = view({
			ping: { hostname: "EU busy", players: 20 },
			region: "EU",
			tags: ["MvM"],
		});
		const seaSmall = view({ ping: { hostname: "SEA small", players: 3 } });
		const seaEmpty = view({ ping: { hostname: "SEA empty", players: 0 } });
		const seaFull = view({ ping: { players: 24, slots: 24 } });
		const seaLocked = view({ ping: { locked: true, players: 10 } });
		const usOffline = view({ ping: null, region: "US" });
		const list = buildHopList(
			[usOffline, seaLocked, seaEmpty, euBusy, seaFull, here, seaSmall],
			here.serverId
		);
		expect(ServerHopResponse.parse(list)).toEqual(list);
		expect(list.here).toBe(here.serverId);
		expect(list.servers.map((s) => s.id)).toEqual([
			seaSmall.serverId,
			seaEmpty.serverId,
			euBusy.serverId,
			here.serverId,
			seaFull.serverId,
			seaLocked.serverId,
			usOffline.serverId,
		]);
		expect(list.servers.filter((s) => s.here)).toHaveLength(1);
		// Busiest other open server, whatever its region.
		expect(list.advert).toBe(euBusy.serverId);
		expect(list.regions.map((r) => [r.key, r.servers, r.players])).toEqual([
			["SEA", 5, 67],
			["EU", 1, 20],
		]);
		expect(list.regions[0]?.name).toBe("Southeast Asia (Malaysia)");
		expect(list.modes.map((m) => m.key)).toEqual([
			"Payload",
			"Mann vs. Machine",
		]);
	});

	test("never advertises a full, locked, offline, empty or own server", () => {
		const here = view({ ping: { players: 5 } });
		const list = buildHopList(
			[
				here,
				view({ ping: { players: 24, slots: 24 } }),
				view({ ping: { locked: true, players: 12 } }),
				view({ ping: null }),
				view({ ping: { players: 0 } }),
			],
			here.serverId
		);
		expect(list.advert).toBeNull();
	});

	test("a server with only Titan+ slots left is listed but not advertised (#1479)", () => {
		const here = view({ ping: { players: 5 } });
		const kept = view({ ping: { players: 22, reserved: 2, slots: 24 } });
		const quiet = view({ ping: { players: 3, reserved: 2, slots: 24 } });
		const list = buildHopList([here, kept, quiet], here.serverId);
		expect(list.advert).toBe(quiet.serverId);
		expect(list.servers.find((s) => s.id === kept.serverId)).toMatchObject({
			free: 2,
			full: false,
		});
	});

	test("an unknown caller sees no here flag and the browser region order", () => {
		const list = buildHopList(
			[
				view({ ping: { players: 1 }, region: "RU" }),
				view({ ping: { players: 1 }, region: "EU" }),
				view({ ping: { players: 1 }, region: "XX" }),
			],
			"f".repeat(24)
		);
		expect(list.here).toBeNull();
		expect(list.servers.some((s) => s.here)).toBe(false);
		expect(list.regions.map((r) => r.key)).toEqual(["EU", "RU", "XX"]);
		expect(list.regions[2]?.name).toBe("XX");
	});
});

describe("partners", () => {
	test("the Renown partner is configured once, under Mann vs. Machine", () => {
		expect(HOP_PARTNERS.map((p) => [p.key, p.mode, p.title])).toEqual([
			["renown", "Mann vs. Machine", "Mann vs. Machine: play on Renown"],
		]);
		expect(serverModes(["mvm"], "")).toEqual(
			HOP_PARTNERS.slice(0, 1).map((p) => p.mode)
		);
	});

	test("feed pick: open, valid address, live first, then most players", () => {
		expect(
			pickPartnerServer({
				servers: [
					{
						connectAddress: "a.renown.tf:27015",
						maxPlayers: 6,
						players: 6,
						status: "live",
					},
					{
						connectAddress: "b.renown.tf:27015",
						maxPlayers: 6,
						players: 1,
						status: "warming",
					},
					{
						connectAddress: "c.renown.tf:27015",
						maxPlayers: 6,
						players: 3,
						status: "warming",
					},
					{
						connectAddress: "d.renown.tf:27015",
						maxPlayers: 6,
						players: 0,
						status: "live",
					},
					{
						connectAddress: "e.renown.tf;quit",
						maxPlayers: 6,
						players: 5,
						status: "live",
					},
					{ connectAddress: null, maxPlayers: 6, players: 2, status: "live" },
				],
			})
		).toEqual({ address: "d.renown.tf:27015", players: 0, slots: 6 });
		expect(
			pickPartnerServer({
				servers: [
					{ connectAddress: "b.renown.tf:27015", maxPlayers: 6, players: 1 },
					{ connectAddress: "c.renown.tf:27015", maxPlayers: 6, players: 3 },
				],
			})
		).toEqual({ address: "c.renown.tf:27015", players: 3, slots: 6 });
		expect(pickPartnerServer({ servers: [] })).toBeNull();
		expect(pickPartnerServer({ servers: "x" })).toBeNull();
		expect(pickPartnerServer(null)).toBeNull();
		expect(pickPartnerServer("<html>")).toBeNull();
	});

	test("a partner adds its mode group even with no Titan server in it", () => {
		const here = view({ ping: { players: 4 } });
		const partner = {
			address: "d.renown.tf:27015",
			key: "renown",
			mode: "Mann vs. Machine",
			name: "Renown",
			players: 2,
			slots: 6,
			text: "Moved.",
			title: "Mann vs. Machine: play on Renown",
			website: "renown.tf",
		};
		const list = buildHopList([here], here.serverId, [partner]);
		expect(ServerHopResponse.parse(list)).toEqual(list);
		expect(list.partners).toEqual([partner]);
		expect(list.modes).toEqual([
			{ key: "Payload", name: "Payload", players: 4, servers: 1 },
			{
				key: "Mann vs. Machine",
				name: "Mann vs. Machine",
				players: 2,
				servers: 0,
			},
		]);
		// The partner never becomes the advert (it is not a Titan server).
		expect(list.advert).toBeNull();
	});
});

describe("numberTwins", () => {
	test("same name in one region: the registry number, else counting on", () => {
		const first = view({
			alias: "titan.tf HK | MvM",
			ping: { hostname: "MvM x1000" },
			region: "HK",
		});
		const second = view({
			alias: "titan.tf HK 2 | MvM",
			ping: { hostname: "MvM x1000" },
			region: "HK",
		});
		const third = view({ ping: { hostname: "MvM x1000" }, region: "HK" });
		const other = view({ ping: { hostname: "MvM x1000" }, region: "US" });
		const views = [first, second, third, other];
		const rows = views.map((v) => toHopServer(v, ""));
		numberTwins(rows, views);
		expect(rows.map((r) => r.name)).toEqual([
			"MvM x1000",
			"MvM x1000 #2",
			"MvM x1000 #3",
			"MvM x1000",
		]);
	});

	test("a long name keeps its number inside the limit", () => {
		const views = [
			view({ ping: { hostname: "y".repeat(90) } }),
			view({ ping: { hostname: "y".repeat(90) } }),
		];
		const rows = views.map((v) => toHopServer(v, ""));
		numberTwins(rows, views);
		expect(rows[1]?.name).toHaveLength(64);
		expect(rows[1]?.name.endsWith(" #2")).toBe(true);
	});
});

describe("docs and titan-hop quote the contract", () => {
	const ROOT = join(import.meta.dir, "../../../../../..");
	const page = readFileSync(
		join(ROOT, "apps/fumadocs/content/docs/servers/index.mdx"),
		"utf8"
	);
	const globals = readFileSync(
		join(ROOT, "game/tf/addons/sourcemod/scripting/titan-hop/globals.sp"),
		"utf8"
	);

	test("refresh interval", () => {
		expect(globals).toContain(
			`#define HOP_REFRESH_SECONDS ${HOP_REFRESH_SECONDS}`
		);
		expect(page).toContain(`updates every ${HOP_REFRESH_SECONDS} seconds`);
	});

	test("partner row title", () => {
		for (const partner of HOP_PARTNERS) {
			expect(page).toContain(`| ${partner.title} |`);
		}
	});

	test("advert interval default", () => {
		const minutes = ADVERT_MINUTES_CVAR_RE.exec(globals)?.[1];
		expect(minutes).toBe("10");
		expect(page).toContain(`Every ${minutes} minutes the chat also names`);
	});
});
