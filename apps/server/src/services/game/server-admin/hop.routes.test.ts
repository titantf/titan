// Server hop routes through the real app with simulated servers:
// GET /servers/hop (auth, shape, "you are here", offline / full / locked,
// partner row from a stubbed feed, ETag/304) and
// GET /players/:steamId64/favorite-servers (presence, trust, disabled servers
// left out). The partner feed is never fetched from the internet here.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { FavoriteServerModel, GameServerModel, mongoose } from "@hype/db";
import {
	FavoriteServersResponse,
	ServerHopResponse,
} from "@hype/game-contract";

import type { App } from "../../../app";
import { seedLive } from "../../servers/live-state/testing";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { HOP_PARTNERS, resetHopPartnerCache } from "./hop-partners";
import { getJson, PLAYER, userIdOf } from "./testing";

const WEAK_ETAG_RE = /^W\/"[0-9a-f]{32}"$/;

let app: App;
const realFetch = globalThis.fetch;
/** What the stubbed partner feed answers (null = network error). */
let feed: unknown = null;
const feedCalls: string[] = [];

beforeAll(async () => {
	app = await setupGameTests(["FavoriteServer"]);
	globalThis.fetch = ((input: Parameters<typeof fetch>[0]) => {
		feedCalls.push(String(input));
		if (feed === null) {
			return Promise.reject(new TypeError("network down"));
		}
		return Promise.resolve(Response.json(feed));
	}) as typeof fetch;
}, 120_000);

afterAll(() => {
	globalThis.fetch = realFetch;
});

beforeEach(async () => {
	await clearGameDb();
	resetHopPartnerCache();
	feed = null;
	feedCalls.length = 0;
});

/**
 * Live state for `sim`'s server as a plugin snapshot `ageSeconds` old (the
 * heartbeat route's write path; the hop list reads the live documents).
 */
async function ping(
	sim: SimServer,
	state: {
		bots?: number;
		connecting?: number;
		hostname: string;
		locked?: boolean;
		map?: string;
		players: number;
		slots?: number;
	},
	ageSeconds = 5
) {
	await seedLive(
		new mongoose.Types.ObjectId(sim.serverId),
		{
			bots: state.bots ?? 0,
			connecting: state.connecting ?? 0,
			hostname: state.hostname,
			locked: state.locked ?? false,
			map: state.map ?? "pl_upward",
			players: state.players,
			slots: state.slots ?? 24,
		},
		new Date(Date.now() - ageSeconds * 1000)
	);
}

const hop = (sim: SimServer) => getJson<ServerHopResponse>(sim, "/servers/hop");

describe("GET /servers/hop", () => {
	test("needs a valid, unsuspended server token", async () => {
		const sim = await createSimServer(app);
		const none = await app.request("/api/game/v1/servers/hop");
		expect(none.status).toBe(401);
		const bad = await app.request("/api/game/v1/servers/hop", {
			headers: { authorization: `Bearer gs_${"x".repeat(40)}` },
		});
		expect(bad.status).toBe(401);
		await GameServerModel.updateOne(
			{ _id: sim.serverId },
			{ $set: { suspendedAt: new Date() } }
		);
		expect((await sim.request("GET", "/servers/hop")).status).toBe(403);
	});

	test("shape, caller flag, offline / full / locked servers and order", async () => {
		const here = await createSimServer(app, { name: "Here" });
		const busy = await createSimServer(app, { name: "busy.titan.tf:27016" });
		const full = await createSimServer(app);
		const locked = await createSimServer(app);
		const offline = await createSimServer(app, { name: "Titan Offline" });
		const stale = await createSimServer(app);
		const eu = await createSimServer(app);
		await GameServerModel.updateMany(
			{ _id: { $in: [eu.serverId] } },
			{ $set: { countryId: "DE", region: "EU", tags: ["MvM", "New"] } }
		);
		await GameServerModel.create({
			address: "10.9.9.9:27015",
			enabled: false,
		});
		// The caller's own heartbeat goes through the real route.
		here.connect("76561198000000301");
		expect((await here.heartbeat()).status).toBe(200);
		await ping(busy, {
			bots: 2,
			hostname: "Titan.TF | Busy Payload",
			players: 12,
		});
		await ping(full, {
			connecting: 1,
			hostname: "Full",
			players: 23,
			slots: 24,
		});
		await ping(locked, { hostname: "Locked", locked: true, players: 1 });
		await ping(stale, { hostname: "Stale", players: 9 }, 600);
		await ping(eu, {
			hostname: "EU MvM",
			map: "mvm_mannworks",
			players: 4,
			slots: 6,
		});

		const res = await hop(here);
		expect(res.status).toBe(200);
		const list = ServerHopResponse.parse(res.body);
		expect(list.here).toBe(here.serverId);
		expect(list.servers).toHaveLength(7);
		const byId = new Map(list.servers.map((s) => [s.id, s]));
		expect(byId.get(here.serverId)).toMatchObject({
			here: true,
			name: "Sim",
			online: true,
			players: 1,
		});
		expect(byId.get(busy.serverId)).toEqual({
			address: "busy.titan.tf:27016",
			bots: 2,
			country: "",
			free: 12,
			full: false,
			here: false,
			id: busy.serverId,
			locked: false,
			map: "Upward",
			modes: ["Payload"],
			name: "Busy Payload",
			online: true,
			place: "SEA",
			players: 12,
			region: "SEA",
			regionName: "Southeast Asia (Malaysia)",
			reserved: 0,
			slots: 24,
		});
		expect(byId.get(full.serverId)).toMatchObject({ free: 0, full: true });
		expect(byId.get(locked.serverId)).toMatchObject({ locked: true });
		expect(byId.get(offline.serverId)).toMatchObject({
			name: "Titan Offline",
			online: false,
		});
		expect(byId.get(stale.serverId)).toMatchObject({ online: false });
		expect(byId.get(eu.serverId)).toMatchObject({
			country: "DE",
			map: "Mannworks",
			modes: ["Mann vs. Machine"],
			place: "DE",
			region: "EU",
		});
		// Joinable same-region first, then other regions, the caller, full or
		// locked, offline last; the advert is the busiest joinable other server.
		expect(list.servers.slice(0, 3).map((s) => s.id)).toEqual([
			busy.serverId,
			eu.serverId,
			here.serverId,
		]);
		expect(list.servers.slice(-2).every((s) => !s.online)).toBe(true);
		expect(list.advert).toBe(busy.serverId);
		expect(list.regions.map((r) => r.key)).toEqual(["SEA", "EU"]);

		// Another server sees itself, not the first caller, as "here".
		const fromBusy = await hop(busy);
		expect(fromBusy.body.here).toBe(busy.serverId);
		expect(fromBusy.body.servers.filter((s) => s.here)).toHaveLength(1);
		expect(fromBusy.body.advert).toBe(eu.serverId);
	});

	test("ETag: 304 for the same list, a new body after a heartbeat", async () => {
		const sim = await createSimServer(app);
		const other = await createSimServer(app);
		await ping(other, { hostname: "Other", players: 3 });
		const first = await sim.request("GET", "/servers/hop");
		const etag = first.headers.get("etag");
		expect(etag).toMatch(WEAK_ETAG_RE);
		expect(first.headers.get("cache-control")).toBe("no-cache");
		const again = await sim.request("GET", "/servers/hop", undefined, {
			"if-none-match": etag ?? "",
		});
		expect(again.status).toBe(304);
		expect(await again.text()).toBe("");
		const listed = await sim.request("GET", "/servers/hop", undefined, {
			"if-none-match": `"nope", ${etag}`,
		});
		expect(listed.status).toBe(304);
		await ping(other, { hostname: "Other", players: 4 }, 1);
		const changed = await sim.request("GET", "/servers/hop", undefined, {
			"if-none-match": etag ?? "",
		});
		expect(changed.status).toBe(200);
		expect(changed.headers.get("etag")).not.toBe(etag);
		// The caller flag is part of the body, so each server has its own ETag.
		const fromOther = await other.request("GET", "/servers/hop");
		expect(fromOther.headers.get("etag")).not.toBe(changed.headers.get("etag"));
	});
});

describe("GET /servers/hop partner row", () => {
	test("the open Renown server from the feed, cached; null address when the feed fails", async () => {
		const sim = await createSimServer(app);
		feed = {
			servers: [
				{
					connectAddress: "mvm1.renown.tf:27015",
					maxPlayers: 6,
					players: 6,
					status: "live",
				},
				{
					connectAddress: "mvm2.renown.tf:27016",
					maxPlayers: 6,
					players: 3,
					status: "live",
				},
			],
		};
		const res = await hop(sim);
		expect(res.status).toBe(200);
		expect(res.body.partners).toEqual([
			{
				address: "mvm2.renown.tf:27016",
				key: "renown",
				mode: "Mann vs. Machine",
				name: "Renown",
				players: 3,
				slots: 6,
				text: HOP_PARTNERS[0]?.text ?? "",
				title: "Mann vs. Machine: play on Renown",
				website: "renown.tf",
			},
		]);
		expect(res.body.modes).toContainEqual({
			key: "Mann vs. Machine",
			name: "Mann vs. Machine",
			players: 3,
			servers: 0,
		});
		expect(feedCalls).toEqual([HOP_PARTNERS[0]?.feedUrl ?? ""]);
		await hop(sim);
		expect(feedCalls).toHaveLength(1);

		resetHopPartnerCache();
		feed = null;
		const down = await hop(sim);
		expect(down.status).toBe(200);
		expect(down.body.partners[0]).toMatchObject({
			address: null,
			players: 0,
			slots: 0,
			website: "renown.tf",
		});
	});
});

describe("GET /players/:steamId64/favorite-servers", () => {
	test("a present player's enabled favourites, newest first", async () => {
		const sim = await createSimServer(app);
		const a = await createSimServer(app);
		const b = await createSimServer(app);
		const hidden = await createSimServer(app);
		await GameServerModel.updateOne(
			{ _id: hidden.serverId },
			{ $set: { enabled: false } }
		);
		const path = `/players/${PLAYER}/favorite-servers`;
		// Not on this server yet.
		const absent = await getJson<{ error: { code: string } }>(sim, path);
		expect(absent.status).toBe(403);
		expect(absent.body.error.code).toBe("NOT_PRESENT");

		sim.connect(PLAYER);
		await sim.flush();
		const empty = await getJson(sim, path);
		expect(empty).toEqual({ body: { serverIds: [] }, status: 200 });

		const userId: mongoose.Types.ObjectId = await userIdOf(PLAYER);
		const at = Date.now();
		await FavoriteServerModel.create([
			{ createdAt: new Date(at - 3000), serverId: a.serverId, userId },
			{ createdAt: new Date(at - 2000), serverId: hidden.serverId, userId },
			{ createdAt: new Date(at - 1000), serverId: b.serverId, userId },
		]);
		const res = await getJson(sim, path);
		expect(res.status).toBe(200);
		expect(FavoriteServersResponse.parse(res.body)).toEqual({
			serverIds: [b.serverId, a.serverId],
		});

		// Present elsewhere does not count.
		expect((await a.request("GET", path)).status).toBe(403);
		expect(
			(await sim.request("GET", "/players/123/favorite-servers")).status
		).toBe(400);
	});

	test("community servers may not read them", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		sim.connect(PLAYER);
		await sim.flush();
		const res = await getJson<{ error: { code: string } }>(
			sim,
			`/players/${PLAYER}/favorite-servers`
		);
		expect(res.status).toBe(403);
		expect(res.body.error.code).toBe("FORBIDDEN_CAPABILITY");
	});
});
