// HTTP-level checks of GET /api/maps/:name: a public read (no sign-in,
// shared caches, the per-address limit of the map reads) that answers 404
// for a name nobody knows, 400 for a name that cannot be a BSP, and for a
// known map only what was measured or set by staff.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { type MapDetail, mapDetailSchema } from "@hype/contracts/maps";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.CLIENT_IP_HEADER = "x-real-ip";

const {
	GameServerModel,
	MapDayModel,
	MapEntryModel,
	MapPlayerDayModel,
	MapPlayerStatModel,
	MapPoolModel,
	MapPoolServerModel,
	MapRecordModel,
	mongoose,
	NewMapModel,
	NovusMissionCompletionModel,
	ServerConnectModel,
	ServerStatModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { clearCache } = await import("../services/stats/cache");
const { MAP_LIST_CACHE } = await import("../services/maps/list");
const { MAP_DETAIL_CACHE } = await import("../services/maps/detail");
const { ROTATIONS_CACHE } = await import("../services/servers/rotations");
const { dayKey } = await import("../services/maps/keys");
const { memoryRateLimits } = await import("../lib/http");
const { PUBLIC_READ_LIMIT } = await import("../lib/rate-limit");

const app = createApp();
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const ANN = "76561198000000001";
const BOB = "76561198000000002";
const CID = "76561198000000003";
let ipSeq = 0;

/** A signed-out request from a fresh address (the limiter counts per address). */
function get(path: string, ip?: string) {
	ipSeq += 1;
	return app.request(path, {
		headers: { "x-real-ip": ip ?? `198.51.100.${ipSeq % 250}` },
	});
}

const errorCode = async (res: Response) =>
	((await res.json()) as { error: { code: string } }).error.code;

beforeAll(async () => {
	await resetTestDatabase();
	const now = Date.now();
	const today = dayKey(now);
	await NewMapModel.insertMany([
		{
			addedAt: new Date("2026-06-01T00:00:00Z"),
			map: "koth_lakeside_final",
			thumbnailUrl: "https://media.example/lakeside.jpg",
		},
	]);
	await MapEntryModel.insertMany([
		{
			creators: [{ name: "Valve" }],
			description: "King of the hill by the lake.",
			name: "koth_lakeside_final",
			rating: { count: 2, distribution: [0, 0, 0, 1, 1], sum: 9 },
		},
		// Reported by our servers, never added to the library.
		{ addedAt: new Date("2026-11-01T00:00:00Z"), name: "pl_seen_b2" },
	]);
	await MapDayModel.insertMany([
		{
			classes: { soldier: { deaths: 3, kills: 6, seconds: 1800 } },
			day: today,
			deaths: 3,
			kills: 6,
			mapName: "koth_lakeside_final",
			roundSeconds: 900,
			rounds: 3,
			wins: { blu: 1, red: 2, stalemate: 0 },
		},
		{
			day: dayKey(now - 60 * DAY_MS),
			mapName: "koth_lakeside_final",
			roundSeconds: 300,
			rounds: 1,
			wins: { blu: 1, red: 0, stalemate: 0 },
		},
	]);
	await ServerStatModel.insertMany([
		{
			bots: 2,
			date: new Date(now - HOUR_MS),
			ip: "10.0.0.1:27015",
			map: "koth_lakeside_final",
			players: 10,
		},
		{
			bots: 0,
			date: new Date(now - 200 * DAY_MS),
			ip: "10.0.0.1:27015",
			map: "koth_lakeside_final",
			players: 20,
		},
	]);
	await ServerConnectModel.insertMany([
		{
			createdAt: new Date(now - HOUR_MS),
			map: "koth_lakeside_final",
			steamId: ANN,
		},
		{
			createdAt: new Date(now - 2 * HOUR_MS),
			map: "koth_lakeside_final",
			steamId: ANN,
		},
		{
			createdAt: new Date(now - 200 * DAY_MS),
			map: "koth_lakeside_final",
			steamId: BOB,
		},
	]);
	await MapPlayerDayModel.insertMany([
		{
			day: today,
			dayAt: new Date(`${today}T00:00:00Z`),
			kills: 6,
			mapName: "koth_lakeside_final",
			rounds: 3,
			seconds: 1800,
			steamId: ANN,
			wins: 2,
		},
	]);
	await MapRecordModel.insertMany([
		{
			at: new Date(now - DAY_MS),
			kind: "fastest-round",
			mapName: "koth_lakeside_final",
			value: 95,
		},
	]);
	// A ranked MvM run on a map of another mode, as the recorder saves it.
	await NovusMissionCompletionModel.collection.insertOne({
		completedAt: new Date(now - DAY_MS),
		map: "pl_seen_b2",
		popfile: "pl_seen_b2_adv_overclock",
		sessionId: new mongoose.Types.ObjectId(),
		steamId: ANN,
		teamSize: 1,
		time: 600,
		unranked: "",
		waves: 3,
		x1000: false,
	});
	// A server that plays a pool with maps nobody added to the library.
	const server = await GameServerModel.create({
		address: "10.0.0.1:27015",
		enabled: true,
	});
	const pool = await MapPoolModel.create({
		maps: [
			{ group: "Payload", map: "pl_Rotation_Only" },
			{ group: "Gun Game", map: "workshop_3239201271" },
			{ group: "Mann vs. Machine", map: "mvm_ma_ep7_3_v3" },
		],
		name: "Multi-mod",
	});
	await MapPoolServerModel.create({
		poolId: pool._id,
		readPoolId: pool._id,
		serverId: server._id,
	});
}, 60_000);

beforeEach(() => {
	clearCache(MAP_LIST_CACHE);
	clearCache(MAP_DETAIL_CACHE);
	clearCache(ROTATIONS_CACHE);
	clearCache("mission-times:");
	memoryRateLimits.clear();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

describe("GET /api/maps/:name", () => {
	test("an unknown map is 404, never cached as a page", async () => {
		const res = await get("/api/maps/cp_nowhere");
		expect(res.status).toBe(404);
		expect(await errorCode(res)).toBe("NOT_FOUND");
		expect(res.headers.get("cache-control") ?? "").not.toContain("public");
	});

	test("a name that cannot be a BSP is 400", async () => {
		for (const name of ["bad name", "-dash", "x".repeat(129)]) {
			// biome-ignore lint/performance/noAwaitInLoops: one bad name at a time
			const res = await get(`/api/maps/${encodeURIComponent(name)}`);
			expect(res.status).toBe(400);
			expect(await errorCode(res)).toBe("VALIDATION_ERROR");
		}
	});

	test("a library map, signed out: the contract's shape with measured numbers", async () => {
		const res = await get("/api/maps/KOTH_Lakeside_Final");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public, max-age=30");
		const body = (await res.json()) as MapDetail;
		expect(mapDetailSchema.safeParse(body).success).toBe(true);
		expect(body).toMatchObject({
			addedAt: "2026-06-01T00:00:00.000Z",
			description: "King of the hill by the lake.",
			hasMissions: false,
			mode: "koth",
			name: "koth_lakeside_final",
			overview: null,
			playersNow: 0,
			serversNow: 0,
			title: "Lakeside",
			workshopId: null,
		});
		expect(body.rating).toEqual({
			average: 4.5,
			count: 2,
			distribution: [0, 0, 0, 1, 1],
		});
		expect(body.shots.map((s) => s.url)).toEqual([
			"https://media.example/lakeside.jpg",
		]);
		// One sample of 8 humans now, one of 20 two hundred days ago.
		expect(body.last30Full).toMatchObject({
			peakPlayers: 8,
			rounds: 3,
			secondsPlayed: 8 * 300,
			sessions: 2,
			uniquePlayers: 1,
		});
		expect(body.last30).toEqual({
			peakPlayers: 8,
			secondsPlayed: 8 * 300,
			uniquePlayers: 1,
		});
		expect(body.allTime).toMatchObject({
			peakPlayers: 20,
			roundSecondsAvg: 300,
			rounds: 4,
			secondsPlayed: 28 * 300,
			sessions: 3,
			uniquePlayers: 2,
			wins: { blu: 2, red: 2, stalemate: 0 },
		});
		expect(body.byClass).toEqual([
			{ class: "soldier", deaths: 3, kills: 6, secondsPlayed: 1800 },
		]);
		expect(body.byHour).toHaveLength(24);
		expect(body.byHour.some((h) => h > 0)).toBe(true);
		expect(body.daily).toHaveLength(90);
		expect(body.daily.at(-1)?.day).toBe(dayKey(Date.now()));
		// Ann joined twice in the last two hours (one day, or two after midnight).
		expect(
			body.daily.reduce((sum, d) => sum + d.uniquePlayers, 0)
		).toBeGreaterThanOrEqual(1);
		expect(body.topPlayers).toEqual([
			{
				avatarUrl: null,
				kills: 6,
				name: "",
				rounds: 3,
				secondsPlayed: 1800,
				steamId: ANN,
				wins: 2,
			},
		]);
		expect(body.records).toMatchObject([
			{ kind: "fastest-round", player: null, value: 95 },
		]);
		expect(body.heat).toBeNull();
	});

	test("a map our servers reported but staff never added", async () => {
		const res = await get("/api/maps/pl_seen_b2");
		expect(res.status).toBe(200);
		const body = (await res.json()) as MapDetail;
		expect(body).toMatchObject({
			addedAt: "2026-11-01T00:00:00.000Z",
			downloadUrl: null,
			// Payload by its name, with an MvM mission somebody finished.
			hasMissions: true,
			name: "pl_seen_b2",
			shots: [],
			title: "Seen",
			topPlayers: [],
		});
		expect(body.allTime.rounds).toBe(0);
	});

	test("who stayed through the map change counts as a player, once", async () => {
		const now = new Date();
		const mapName = "gg_stayed_v1";
		const day = dayKey(now);
		const dayAt = new Date(`${day}T00:00:00Z`);
		await MapEntryModel.create({ name: mapName });
		// Ann joined on the map and played it, Bob came with the map change.
		await ServerConnectModel.create({
			createdAt: now,
			map: mapName,
			steamId: ANN,
		});
		await MapPlayerDayModel.insertMany([
			{ day, dayAt, mapName, seconds: 600, steamId: ANN },
			{ day, dayAt, mapName, seconds: 900, steamId: BOB },
		]);
		// Cid last played it months ago: his row of that day is gone.
		await MapPlayerStatModel.insertMany([
			{ mapName, seconds: 600, steamId: ANN },
			{ mapName, seconds: 900, steamId: BOB },
			{ mapName, seconds: 300, steamId: CID },
		]);
		const res = await get(`/api/maps/${mapName}`);
		expect(res.status).toBe(200);
		const body = (await res.json()) as MapDetail;
		expect(body.allTime).toMatchObject({ sessions: 1, uniquePlayers: 3 });
		expect(body.last30Full).toMatchObject({ sessions: 1, uniquePlayers: 2 });
		expect(body.daily.find((d) => d.day === day)?.uniquePlayers).toBe(2);
	});

	test("a map only a server's rotation has, a Workshop one by its name", async () => {
		for (const name of ["pl_Rotation_Only", "gg_badworks_v18"]) {
			// biome-ignore lint/performance/noAwaitInLoops: one map at a time
			const res = await get(`/api/maps/${name.toLowerCase()}`);
			expect(res.status).toBe(200);
			const body = (await res.json()) as MapDetail;
			expect(mapDetailSchema.safeParse(body).success).toBe(true);
			expect(body).toMatchObject({
				addedAt: null,
				downloadUrl: null,
				name,
				rotationServers: 1,
				shots: [],
			});
		}
	});

	test("a map only the MvM missions name", async () => {
		// In the shipped mission list, in no library, pool or record.
		const res = await get("/api/maps/mvm_shank_rc4");
		expect(res.status).toBe(200);
		const body = (await res.json()) as MapDetail;
		expect(mapDetailSchema.safeParse(body).success).toBe(true);
		expect(body).toMatchObject({
			addedAt: null,
			hasMissions: true,
			mode: "mvm",
			name: "mvm_shank_rc4",
			shots: [],
		});
	});

	test("a map on hold is in the pool but in no rotation", async () => {
		expect((await get("/api/maps/mvm_ma_ep7_3_v3")).status).toBe(404);
	});

	test("one address gets 429 after its map reads of a minute", async () => {
		const ip = "203.0.113.250";
		const statuses = await Promise.all(
			Array.from(
				{ length: PUBLIC_READ_LIMIT },
				async () => (await get("/api/maps/koth_lakeside_final", ip)).status
			)
		);
		expect(statuses.every((s) => s === 200)).toBe(true);
		const over = await get("/api/maps/koth_lakeside_final", ip);
		expect(over.status).toBe(429);
		expect(await errorCode(over)).toBe("RATE_LIMITED");
		expect((await get("/api/maps/koth_lakeside_final")).status).toBe(200);
	}, 30_000);
});
