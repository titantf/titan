// Servers package data: the daily raid link, the player chart rollups, a map's
// history and the TTL retention of the ephemeral collections.
// The routes (costs, RCON, registry, map requests) are in routes.test.ts.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL =
	process.env.TEST_DATABASE_URL_SERVERS_ROUTES ?? SERVER_TEST_DB_URL;
// The server modules connect on import: point them at the test database first.
process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	DailyRaidModel,
	EPHEMERAL_RETENTION_SECONDS,
	GameServerModel,
	HEARTBEAT_PLAYER_RETENTION_SECONDS,
	HEARTBEAT_RETENTION_SECONDS,
	HeartbeatPingModel,
	HeartbeatPlayerModel,
	HeartbeatSeedModel,
	mongoose,
	RconCommandModel,
	ServerStatDailyModel,
	ServerStatModel,
} = await import("@hype/db");
const { publicRoutes } = await import("../../routes/servers/public");
const { getDailyRaid } = await import("./integrations");
const { clearServerStatsCache, getServerStats, rollupServerStats } =
	await import("./stats");

beforeAll(async () => {
	if (mongoose.connection.readyState === 0) {
		await mongoose.connect(DB_URL);
	}
	await mongoose.connection.asPromise();
	await resetTestDatabase();
	await Promise.all(
		[
			DailyRaidModel,
			HeartbeatSeedModel,
			RconCommandModel,
			ServerStatDailyModel,
			ServerStatModel,
		].map(async (m) => {
			await m.createCollection();
			await m.syncIndexes();
		})
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	clearServerStatsCache();
	const collections = await mongoose.connection.db?.collections();
	await Promise.all((collections ?? []).map((c) => c.deleteMany({})));
});

/* ------------------------------- daily raid ------------------------------ */

describe("getDailyRaid", () => {
	test("new raids (feed activity) link to /raids", async () => {
		await DailyRaidModel.create({
			activityId: new mongoose.Types.ObjectId(),
			day: "2026-10-15",
			gamemode: "Machine Attacks",
		});
		expect(await getDailyRaid()).toEqual({
			gamemode: "Machine Attacks",
			href: "/raids",
			postId: null,
		});
	});

	test("migrated raids link to the activity page of their post", async () => {
		const postId = new mongoose.Types.ObjectId();
		await DailyRaidModel.create({ day: "2020-01-01", gamemode: "MvM", postId });
		const raid = await getDailyRaid();
		expect(raid?.href).toBe(`/activity/${postId}`);
		expect(raid?.href.startsWith("/posts/")).toBe(false);
	});

	test("no raid → null", async () => {
		expect(await getDailyRaid()).toBeNull();
	});
});

/* --------------------------------- charts -------------------------------- */

describe("server stats rollup", () => {
	const IP = "1.2.3.4:27015";
	const NOW = Date.parse("2026-10-15T12:00:00Z");
	const sample = (
		iso: string,
		players: number,
		bots = 0,
		ip = IP,
		serverId?: InstanceType<typeof mongoose.Types.ObjectId>
	) =>
		ServerStatModel.create({
			bots,
			date: new Date(iso),
			ip,
			players,
			serverId,
		});

	test("all-time peaks come from the rollup plus today's samples", async () => {
		await sample("2026-10-13T01:00:00Z", 10, 2);
		await sample("2026-10-13T05:00:00Z", 20, 4);
		await sample("2026-10-14T05:00:00Z", 7);
		await sample("2026-10-15T05:00:00Z", 12, 1);
		await sample("2026-10-15T06:00:00Z", 3, 0, "9.9.9.9:27015");

		const stats = await getServerStats(IP, NOW);
		expect(stats.allTime).toEqual([
			{ day: "2026-10-13", players: 16 },
			{ day: "2026-10-14", players: 7 },
			{ day: "2026-10-15", players: 11 },
		]);
		expect(stats.last24h).toEqual([
			{ date: "2026-10-15T05:00:00.000Z", players: 11 },
		]);
		// Completed days are rolled up; today stays raw.
		const rolled = await ServerStatDailyModel.find({ ip: IP })
			.sort({ day: 1 })
			.lean();
		expect(rolled.map((r) => [r.day, r.peak])).toEqual([
			["2026-10-13", 16],
			["2026-10-14", 7],
		]);
	});

	test("a server that moved keeps its history, and only its own", async () => {
		const OLD = "1.2.3.5:27015";
		const { _id: own } = await GameServerModel.create({ address: IP });
		const other = new mongoose.Types.ObjectId();
		// Before the samples named their server.
		await sample("2026-10-12T05:00:00Z", 5, 0, OLD);
		await sample("2026-10-13T05:00:00Z", 9, 0, OLD, own);
		await sample("2026-10-14T19:00:00Z", 8, 0, OLD, own);
		await sample("2026-10-14T21:00:00Z", 7, 0, IP, own);
		await sample("2026-10-15T05:00:00Z", 11, 0, IP, own);
		// Who had the new address before, and who has the old one now.
		await sample("2026-10-12T05:00:00Z", 40, 0, IP, other);
		await sample("2026-10-15T01:00:00Z", 30, 0, OLD, other);

		const stats = await getServerStats(IP, NOW);
		expect(stats.allTime).toEqual([
			{ day: "2026-10-12", players: 5 },
			{ day: "2026-10-13", players: 9 },
			{ day: "2026-10-14", players: 8 },
			{ day: "2026-10-15", players: 11 },
		]);
		expect(stats.last24h.map((point) => point.players)).toEqual([8, 7, 11]);
	});

	test("right after a move the chart has the old address", async () => {
		const OLD = "1.2.3.5:27015";
		const { _id: own } = await GameServerModel.create({ address: IP });
		await sample("2026-10-14T05:00:00Z", 9, 0, OLD, own);
		await sample("2026-10-13T05:00:00Z", 40);
		expect((await getServerStats(IP, NOW)).allTime).toEqual([
			{ day: "2026-10-14", players: 9 },
		]);
	});

	test("rollup is incremental and recomputes the last rolled day", async () => {
		await sample("2026-10-13T01:00:00Z", 5);
		expect(await rollupServerStats(IP, NOW)).toBe(1);
		// A late sample for the last rolled day is picked up next time.
		await sample("2026-10-13T23:00:00Z", 9);
		expect(await rollupServerStats(IP, NOW)).toBe(1);
		const day = await ServerStatDailyModel.findOne({
			day: "2026-10-13",
			ip: IP,
		}).lean();
		expect(day?.peak).toBe(9);
		expect(await ServerStatDailyModel.countDocuments({ ip: IP })).toBe(1);
	});

	test("concurrent rollups converge on one row per day", async () => {
		await sample("2026-10-12T01:00:00Z", 4);
		await sample("2026-10-13T01:00:00Z", 6);
		await Promise.all(
			Array.from({ length: 8 }, () => rollupServerStats(IP, NOW))
		);
		expect(await ServerStatDailyModel.countDocuments({ ip: IP })).toBe(2);
	});

	test("results are memoised per address", async () => {
		await sample("2026-10-15T05:00:00Z", 12);
		const first = await getServerStats(IP, NOW);
		await sample("2026-10-15T06:00:00Z", 20);
		expect(await getServerStats(IP, NOW + 60_000)).toEqual(first);
		clearServerStatsCache();
		const fresh = await getServerStats(IP, NOW + 60_000);
		expect(fresh.allTime.at(-1)?.players).toBe(20);
	});
});

/* ------------------------------- map history ------------------------------ */

describe("GET /maps/info/:map", () => {
	test("the history is read once for all visitors of a few minutes", async () => {
		const map = "koth_history_once";
		const peakNow = async () => {
			const res = await publicRoutes.request(`/maps/info/${map}`);
			expect(res.status).toBe(200);
			const { history } = (await res.json()) as {
				history: { day: string; peak: number }[];
			};
			return history.map((row) => row.peak);
		};
		const date = new Date();
		const one = { bots: 2, date, map };
		await ServerStatModel.create({ ...one, ip: "1.2.3.4:27015", players: 12 });
		expect(await peakNow()).toEqual([10]);
		await ServerStatModel.create({ ...one, ip: "1.2.3.5:27015", players: 22 });
		expect(await peakNow()).toEqual([10]);
	});
});

/* ------------------------------- retention ------------------------------- */

describe("ephemeral collections expire", () => {
	const ttlOf = async (model: {
		collection: { indexes: () => Promise<{ expireAfterSeconds?: number }[]> };
	}) => {
		const indexes = await model.collection.indexes();
		return indexes.find((i) => i.expireAfterSeconds !== undefined)
			?.expireAfterSeconds;
	};

	test("seeds and RCON commands have TTL indexes", async () => {
		expect(await ttlOf(HeartbeatSeedModel)).toBe(EPHEMERAL_RETENTION_SECONDS);
		expect(await ttlOf(RconCommandModel)).toBe(EPHEMERAL_RETENTION_SECONDS);
	});

	test("heartbeat players expire after an hour, pings after 7 days", async () => {
		for (const model of [HeartbeatPingModel, HeartbeatPlayerModel]) {
			// biome-ignore lint/performance/noAwaitInLoops: two collections
			await model.createCollection();
			await model.syncIndexes();
		}
		// Every reader looks only at players of a live ping (< 180 s).
		expect(HEARTBEAT_PLAYER_RETENTION_SECONDS).toBe(3600);
		expect(await ttlOf(HeartbeatPlayerModel)).toBe(
			HEARTBEAT_PLAYER_RETENTION_SECONDS
		);
		// Presence corroboration reads older pings.
		expect(await ttlOf(HeartbeatPingModel)).toBe(HEARTBEAT_RETENTION_SECONDS);
		// Nothing reads players by steamId and time.
		const keys = (await HeartbeatPlayerModel.collection.indexes()).map(
			(i) => i.key
		);
		expect(keys).not.toContainEqual({ steamId: 1, time: -1 });
	});
});
