import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { readFile } from "node:fs/promises";

import {
	GameServerModel,
	HeartbeatPingModel,
	HeartbeatSeedModel,
	mongoose,
	ProfileModel,
	RconCommandModel,
	ServerStatModel,
	ServersConfigModel,
} from "@hype/db";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";
import { parseInfo } from "./a2s-parse";
import { buildSections, regionAggregates } from "./browser-model";
import {
	CONNECT_TARGET_RE,
	calculateLevel,
	cleanHostname,
	connectAliasSchema,
	connectTarget,
	prettyMapName,
	serverRegion,
} from "./format";
import {
	ackRconCommand,
	BROADCAST_JOB,
	BROADCAST_MAX_AGE_MS,
	claimRconCommands,
	createSeed,
	expireStaleBroadcasts,
	hashServerToken,
	queueRconCommand,
	quoteChatLine,
	recordHeartbeat,
	rotateServerToken,
	serverFromToken,
} from "./game";
import { broadcastSeeds, formatSeedDate } from "./jobs";
import { getLivePings, getServerViews, shownCountryId } from "./live";
import { applyA2sMiss } from "./live-state/reduce-a2s";
import { updateLive } from "./live-state/store";

const DB_URL = process.env.SERVERS_TEST_DATABASE_URL ?? SERVER_TEST_DB_URL;

const STEAM_A = "76561198000004321"; // [U:1:39738593]
const STEAM_B = "76561197960265730";

beforeAll(async () => {
	await mongoose.connect(DB_URL);
	await resetTestDatabase();
	await Promise.all(
		[
			GameServerModel,
			HeartbeatPingModel,
			HeartbeatSeedModel,
			RconCommandModel,
			ServerStatModel,
			ServersConfigModel,
			ProfileModel,
		].map((m) => m.syncIndexes())
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await Promise.all(
		[
			"game_servers",
			"heartbeat_pings",
			"heartbeat_players",
			"heartbeat_seeds",
			"rcon_commands",
			"server_stats",
			"servers_config",
			"profiles",
		].map((name) => mongoose.connection.collection(name).deleteMany({}))
	);
});

const makeServer = (address: string, extra: Record<string, unknown> = {}) =>
	GameServerModel.create({
		address,
		alias: address,
		countryId: "SG",
		flagId: "sg",
		region: "SEA",
		...extra,
	});

const heartbeat = (overrides: Record<string, unknown> = {}) => ({
	bots: 0,
	connecting: 0,
	currentWave: 0,
	gameVersion: "8622567",
	hostname: "Titan.TF [SG] | Machine Attacks",
	locked: false,
	map: "pl_badwater",
	mission: "",
	playerList: [],
	players: 0,
	pluginVersion: "1.0.0",
	slots: 24,
	smVersion: "1.11",
	status: "",
	totalWaves: 0,
	...overrides,
});

const ALIAS_RE = /\balias: "([^"]*)"/g;

describe("connect targets (steam://connect/<alias|address>)", () => {
	test("a display name in alias falls back to the address", () => {
		const address = "sg1.demo.titan.tf:27015";
		expect(connectTarget({ address, alias: "Titan MvM #1" })).toBe(address);
		expect(connectTarget({ address, alias: "" })).toBe(address);
		expect(connectTarget({ address, alias: "mvm.titan.tf:27016" })).toBe(
			"mvm.titan.tf:27016"
		);
		expect(connectTarget({ address, alias: "mvm.titan.tf" })).toBe(
			"mvm.titan.tf"
		);
	});

	test("the admin form only accepts host[:port] (or nothing) as alias", () => {
		expect(connectAliasSchema.safeParse("Titan MvM #1").success).toBe(false);
		expect(connectAliasSchema.safeParse("mvm.titan.tf:27015").success).toBe(
			true
		);
		expect(connectAliasSchema.safeParse(" ").success).toBe(true);
	});

	test("demo servers seed connectable aliases", async () => {
		// Read as text: importing the seed would connect to the dev database.
		const source = await readFile(
			new URL("../../scripts/seed-demo/sections/servers.ts", import.meta.url),
			"utf8"
		);
		const aliases = [...source.matchAll(ALIAS_RE)].map((m) => m[1]);
		expect(aliases.length).toBeGreaterThanOrEqual(7);
		for (const alias of aliases) {
			expect(alias === "" || CONNECT_TARGET_RE.test(alias ?? "")).toBe(true);
		}
	});
});

describe("legacy formatting rules", () => {
	test("hostname cleanup strips network prefixes and decorations", () => {
		expect(cleanHostname("Titan.TF [SG] | Machine Attacks ►")).toBe(
			"Machine Attacks"
		);
		expect(cleanHostname("titan.tf [SG] | Machine Attacks ►")).toBe(
			"Machine Attacks"
		);
		expect(cleanHostname("Attack on Teufort Official Server - ✦ MvM ✦")).toBe(
			"MvM"
		);
		expect(cleanHostname("Something | AOT")).toBe("Something / AOT");
		expect(cleanHostname("\u0001Plain")).toBe("Plain");
	});

	test("map names", () => {
		expect(prettyMapName("cp_dust_bowl")).toBe("Dust Bowl");
		expect(prettyMapName("itemtest")).toBe("Itemtest");
	});

	test("CalculateLevel", () => {
		expect(calculateLevel(0)).toBe(1);
		expect(calculateLevel(999)).toBe(1);
		expect(calculateLevel(5000)).toBe(5);
		expect(calculateLevel(25_000)).toBe(25);
		expect(calculateLevel(45_000)).toBe(26);
	});

	test("seed request date is printed in UTC", () => {
		expect(formatSeedDate(new Date("2024-01-02T03:04:05Z"))).toBe(
			"02 Jan 2024, 03:04:05 UTC"
		);
		// 07:04 on the 2nd in Singapore is still the 1st in UTC.
		expect(formatSeedDate(new Date("2024-01-02T07:04:05+08:00"))).toBe(
			"01 Jan 2024, 23:04:05 UTC"
		);
	});

	test("A2S_INFO parser", () => {
		const s = (v: string) => Buffer.from(`${v}\0`, "utf8");
		const payload = Buffer.concat([
			Buffer.from([0x49, 17]),
			s("Novus #1"),
			s("mvm_mannworks"),
			s("tf"),
			s("Team Fortress"),
			Buffer.from([0xb8, 0x01, 6, 32, 2, 0x64, 0x6c, 0, 1]),
			s("8622567"),
		]);
		expect(parseInfo(payload)).toEqual({
			bots: 2,
			folder: "tf",
			game: "Team Fortress",
			locked: false,
			map: "mvm_mannworks",
			maxPlayers: 32,
			name: "Novus #1",
			players: 6,
			version: "8622567",
		});
	});
});

describe("heartbeats", () => {
	test("latest ping within 180 s wins; stale servers are dead", async () => {
		const live = await makeServer("sg.one:27015", { tags: ["mvm"] });
		const stale = await makeServer("sg.two:27015");
		const now = Date.now();
		await recordHeartbeat(
			live._id,
			heartbeat({ players: 3 }),
			new Date(now - 60_000)
		);
		await recordHeartbeat(
			live._id,
			heartbeat({ players: 5 }),
			new Date(now - 10_000)
		);
		await recordHeartbeat(stale._id, heartbeat(), new Date(now - 200_000));

		const pings = await getLivePings(now);
		expect(pings).toHaveLength(1);
		expect(pings[0]?.players).toBe(5);

		const { views, raid } = await getServerViews(now);
		const dead = views.find((v) => v.serverId === String(stale._id));
		expect(dead?.live).toBe(false);
		expect(dead?.lastHeartbeatAt).not.toBeNull();

		const sections = buildSections(views, "", raid);
		expect(sections[0]?.key).toBe("lfp");
		expect(sections[0]?.serverIds).toEqual([String(live._id)]);
		expect(sections.find((s) => s.key === "mvm")).toBeDefined();

		const all = regionAggregates(views).find((r) => r.region === "ALL");
		expect(all?.players).toBe(5);
		expect(all?.width).toBeCloseTo((5 / 24) * 100 + 5);
	});

	test("a server left on the default region is listed where its country is", async () => {
		await makeServer("hk.one:27015", { countryId: "HK", region: "SEA" });
		await makeServer("sg.one:27015", { countryId: "SG", region: "SEA" });
		const { views } = await getServerViews();
		expect(
			Object.fromEntries(views.map((v) => [v.address, v.region]))
		).toMatchObject({ "hk.one:27015": "HK", "sg.one:27015": "SEA" });
		expect(serverRegion({ countryId: "ny", region: "SEA" })).toBe("US");
		// A region somebody picked stays, and so does an unknown country.
		expect(serverRegion({ countryId: "HK", region: "EU" })).toBe("EU");
		expect(serverRegion({ countryId: "ZZ", region: "" })).toBe("SEA");
		// #1197: a legacy "VA" (Vatican City to flag lookups) on a US server
		// shows as US, also when the row has no picked region.
		expect(shownCountryId({ countryId: "VA", region: "SEA" })).toBe("US");
		expect(shownCountryId({ countryId: "VA", region: "" })).toBe("US");
		expect(shownCountryId({ countryId: "VA", region: "US" })).toBe("US");
		expect(shownCountryId({ countryId: "HK", region: "SEA" })).toBe("HK");
		expect(shownCountryId({ countryId: "", region: "US" })).toBe("");
	});

	test("down and unknown are told apart: statusKnown needs a recent poll", async () => {
		const server = await makeServer("sg.poll:27015");
		const at = Date.now();
		expect((await getServerViews(at)).statusKnown).toBe(false);
		await updateLive(
			server._id,
			(doc) => applyA2sMiss(doc, "timeout", new Date(at)),
			new Date(at)
		);
		const down = await getServerViews(at + 1000);
		expect(down.statusKnown).toBe(true);
		expect(down.views[0]?.state).toBeNull();
		// The poller stopped: an hour later nobody knows.
		expect((await getServerViews(at + 3_600_000)).statusKnown).toBe(false);
	});

	test("each view carries its ping point; a stored address the browser would refuse becomes empty", async () => {
		const withPing = await makeServer("sg.ping:27015", {
			pingUrl: "https://ping-sg1.titan.tf/",
		});
		// Written around the admin form (a script, an old import): never sent on.
		const outside = await makeServer("sg.outside:27015", {
			pingUrl: "https://sin-speed.hetzner.com/",
		});
		const none = await makeServer("sg.none:27015");
		await recordHeartbeat(withPing._id, heartbeat(), new Date());

		const { views } = await getServerViews();
		const byId = new Map(views.map((v) => [v.serverId, v]));
		expect(byId.get(String(withPing._id))?.pingUrl).toBe(
			"https://ping-sg1.titan.tf/"
		);
		expect(byId.get(String(outside._id))?.pingUrl).toBe("");
		expect(byId.get(String(none._id))?.pingUrl).toBe("");
	});

	test("heartbeat players are stored as SteamID64 and joined to profiles", async () => {
		const server = await makeServer("sg.three:27015");
		await ProfileModel.create({
			name: "Player A",
			score: 30_000,
			steamId: STEAM_A,
			userId: new mongoose.Types.ObjectId(),
		});
		await recordHeartbeat(
			server._id,
			heartbeat({
				playerList: [
					{ class: 5, sessionTime: 600, steamId: "[U:1:39738593]", team: 2 },
					{ class: 1, sessionTime: 60, steamId: "not-a-steamid", team: 3 },
				],
				players: 2,
			})
		);
		const { views } = await getServerViews();
		const view = views.find((v) => v.serverId === String(server._id));
		expect(view?.players).toHaveLength(1);
		expect(view?.players[0]).toMatchObject({
			className: "medic",
			level: 25,
			sessionMinutes: 10,
			steamId: STEAM_A,
			team: "red",
		});
	});

	test("server tokens are stored hashed and resolve the server", async () => {
		const server = await makeServer("sg.four:27015");
		const token = await rotateServerToken(server._id);
		expect(token).toBeString();
		const stored = await GameServerModel.findById(server._id)
			.select("+apiKeyHash")
			.lean();
		expect(stored?.apiKeyHash).toBe(hashServerToken(token as string));
		expect(String((await serverFromToken(token as string))?._id)).toBe(
			String(server._id)
		);
		expect(await serverFromToken("gs_wrong_token_value_123")).toBeNull();
	});
});

describe("RCON queue", () => {
	test("parallel polls claim every command exactly once", async () => {
		const server = await makeServer("sg.rcon:27015");
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: ordered inserts
			await queueRconCommand({
				command: `sm_say ${i}`,
				issuerSteamId: STEAM_A,
				serverId: server._id,
			});
		}
		const results = await Promise.all(
			Array.from({ length: 10 }, () => claimRconCommands(server._id, 10))
		);
		const ids = results.flat().map((r) => r.id);
		expect(ids).toHaveLength(5);
		expect(new Set(ids).size).toBe(5);
		expect(await RconCommandModel.countDocuments({ issued: false })).toBe(0);
	});

	test("only the owning server can acknowledge, once", async () => {
		const a = await makeServer("sg.a:27015");
		const b = await makeServer("sg.b:27015");
		const cmd = await queueRconCommand({ command: "status", serverId: a._id });
		await claimRconCommands(a._id);
		expect(await ackRconCommand(b._id, String(cmd._id), "nope")).toBe(false);
		const acks = await Promise.all([
			ackRconCommand(a._id, String(cmd._id), "ok 1"),
			ackRconCommand(a._id, String(cmd._id), "ok 2"),
		]);
		expect(acks.filter(Boolean)).toHaveLength(1);
	});

	test("a row queued with an empty response still takes its ack (#826)", async () => {
		const server = await makeServer("sg.empty:27015");
		const cmd = await RconCommandModel.create({
			command: "sm plugins list",
			response: "",
			serverId: server._id,
		});
		await claimRconCommands(server._id);
		expect(await ackRconCommand(server._id, String(cmd._id), "out")).toBe(true);
		expect((await RconCommandModel.findById(cmd._id).lean())?.response).toBe(
			"out"
		);
		expect(await ackRconCommand(server._id, String(cmd._id), "again")).toBe(
			false
		);
		const quiet = await queueRconCommand({
			command: "sv_tags",
			serverId: server._id,
		});
		await claimRconCommands(server._id);
		expect(await ackRconCommand(server._id, String(quiet._id), "")).toBe(true);
	});

	test("stale broadcasts are never handed out and expire (#826)", async () => {
		const server = await makeServer("sg.stale:27015");
		const now = new Date();
		const old = new Date(now.getTime() - BROADCAST_MAX_AGE_MS - 60_000);
		await RconCommandModel.create([
			{
				command: "sm_ga_chat old",
				createdAt: old,
				issuerJob: BROADCAST_JOB,
				serverId: server._id,
			},
			{ command: "status", createdAt: old, serverId: server._id },
			{
				command: "sm_ga_chat new",
				createdAt: now,
				issuerJob: BROADCAST_JOB,
				serverId: server._id,
			},
		]);
		const claimed = await claimRconCommands(server._id, 10, now);
		expect(claimed.map((item) => item.command)).toEqual([
			"status",
			"sm_ga_chat new",
		]);
		expect(await expireStaleBroadcasts(now)).toBe(1);
		expect(await RconCommandModel.countDocuments()).toBe(2);
	});

	test("a chat line with colours is handed out in quotes, as one word for the game (#5303)", () => {
		expect(quoteChatLine("sm_ga_chat {#FF0000}H{#00FF00}i")).toBe(
			'sm_ga_chat "{#FF0000}H{#00FF00}i"'
		);
		for (const unchanged of [
			'sm_ga_chat {red}say "hi"',
			`sm_ga_chat {red}${"a".repeat(494)}`,
		]) {
			expect(quoteChatLine(unchanged)).toBe(unchanged);
		}
	});
});

describe("seeds", () => {
	test("cooldown per player / server", async () => {
		const server = await makeServer("sg.seed:27015");
		expect((await createSeed(server._id, STEAM_A)).ok).toBe(true);
		expect(await createSeed(server._id, STEAM_B)).toEqual({
			ok: false,
			reason: "COOLDOWN",
		});
		expect((await createSeed(server._id, "garbage")).ok).toBe(false);
	});

	test("concurrent broadcasts announce each seed exactly once", async () => {
		await ServersConfigModel.create({
			key: "servers",
			seedWebhookUrl: "https://discord.com/api/webhooks/1/abc",
		});
		const servers = await Promise.all(
			[1, 2, 3].map((i) => makeServer(`sg.s${i}:27015`))
		);
		for (const s of servers) {
			// biome-ignore lint/performance/noAwaitInLoops: setup
			await recordHeartbeat(s._id, heartbeat({ players: 1 }));
			await HeartbeatSeedModel.create({ serverId: s._id, steamId: STEAM_A });
		}
		const posted: string[] = [];
		const fetchImpl = ((_url: string, init?: RequestInit) => {
			posted.push(String(init?.body));
			return Promise.resolve(new Response(null, { status: 204 }));
		}) as typeof fetch;
		const runs = await Promise.all(
			Array.from({ length: 4 }, () => broadcastSeeds({ fetchImpl }))
		);
		expect(runs.reduce((n, r) => n + r.sent, 0)).toBe(3);
		expect(posted).toHaveLength(3);
		expect(posted[0]).toContain("is Looking for Players!");
		expect(
			await HeartbeatSeedModel.countDocuments({ broadcasted: false })
		).toBe(0);
	});
});
