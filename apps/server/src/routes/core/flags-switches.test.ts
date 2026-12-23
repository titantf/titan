// GET /api/core/flags/switches: the env switch that holds factions off
// (lib/feature-gate.ts), whether this server has TF2's HUD files and whether
// a game server is registered, reported signed out as on/off booleans and
// nothing else. Factions is unset here as in production, and this suite runs
// without TF2_HUD_BASE_DIR, so both answer off.
// `servers` follows the game server registry (services/servers/servers-live.ts)
// and `missionTimes` the ranked mission times (services/stats/mission-times.ts).
import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
// Unset, as in production: the feature stays off.
delete process.env.FACTIONS_API_ENABLED;

const { GameServerModel, mongoose, NovusMissionCompletionModel } = await import(
	"@hype/db"
);
const { featureSwitchesResponseSchema } = await import("@hype/contracts/flags");
const { createApp } = await import("../../app");
const { featureOn } = await import("../../lib/feature-gate");
const { clearServersLive } = await import(
	"../../services/servers/servers-live"
);
const { clearCache } = await import("../../services/stats/cache");
const { serverHudBase } = await import("../../services/tf2/hud/base");

const app = createApp();

const clearRows = () =>
	Promise.all([
		GameServerModel.deleteMany({}),
		NovusMissionCompletionModel.deleteMany({}),
	]);

afterAll(async () => {
	await clearRows();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await clearRows();
	clearCache("mission-times:");
	clearServersLive();
});

const switches = async () =>
	(await (await app.request("/api/core/flags/switches")).json()) as Record<
		string,
		unknown
	>;

describe("GET /api/core/flags/switches", () => {
	test("answers each switch as the server reads it, publicly cacheable", async () => {
		const res = await app.request("/api/core/flags/switches");
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const body = await res.json();
		expect(body).toEqual({
			factions: featureOn("FACTIONS_API_ENABLED"),
			hud: serverHudBase.ready(),
			missionTimes: false,
			servers: false,
		});
		expect(body).toEqual({
			factions: false,
			hud: false,
			missionTimes: false,
			servers: false,
		});
	});

	test("exposes only the on/off booleans", async () => {
		const body = await switches();
		expect(Object.keys(body).sort()).toEqual([
			"factions",
			"hud",
			"missionTimes",
			"servers",
		]);
		expect(featureSwitchesResponseSchema.safeParse(body).success).toBe(true);
		expect(
			featureSwitchesResponseSchema.safeParse({ ...body, guilds: true }).success
		).toBe(false);
	});

	test("servers is off with no registered server and on with one", async () => {
		expect((await switches()).servers).toBe(false);
		await GameServerModel.create({
			address: "203.0.113.20:27015",
			alias: "203.0.113.20:27015",
			countryId: "SG",
			flagId: "sg",
			region: "SEA",
		});
		clearServersLive();
		expect((await switches()).servers).toBe(true);
		await GameServerModel.deleteMany({});
		clearServersLive();
		expect((await switches()).servers).toBe(false);
	});

	test("missionTimes is on only once a ranked mission time exists", async () => {
		const row = {
			completedAt: new Date(),
			map: "mvm_ma_ep2_3_v4",
			popfile: "mvm_ma_ep2_3_v4_int_default",
			steamId: "76561198700000001",
			time: 300,
			x1000: false,
		};
		const save = async (extra: object) => {
			await NovusMissionCompletionModel.collection.insertOne({
				...row,
				...extra,
				sessionId: new mongoose.Types.ObjectId(),
			});
			clearCache("mission-times:");
		};
		// Older than the rules, then a run with cheats.
		await save({});
		await save({ unranked: "cheats" });
		expect((await switches()).missionTimes).toBe(false);
		await save({ unranked: "" });
		expect((await switches()).missionTimes).toBe(true);
	});

	test("the gated API agrees with the factions switch", async () => {
		expect((await app.request("/api/factions")).status).toBe(404);
	});
});
