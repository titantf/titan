// HTTP-level checks of GET /api/stats/leaderboards/missions (#1443): open to
// everybody, cacheable, one mission at a time, and a plain empty board.
//   cd apps/server && bun test src/routes/stats-missions.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { MissionTimesBoard } from "@hype/contracts/mission-times";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, NovusMissionCompletionModel, ProfileModel } = await import(
	"@hype/db"
);
const { createApp } = await import("../app");
const { clearCache } = await import("../services/stats/cache");
const { missionTimesResponse } = await import("./stats/schemas");

const app = createApp();
const PATH = "/api/stats/leaderboards/missions";
const PLAYER = "76561198700000001";
const NO_PROFILE = "76561198700000002";

const get = (query = "") => app.request(`${PATH}${query}`);
const read = async (query = "") =>
	(await (await get(query)).json()) as MissionTimesBoard;

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	clearCache();
	await Promise.all(
		[NovusMissionCompletionModel, ProfileModel].map((model) =>
			model.collection.deleteMany({})
		)
	);
});

/** A ranked run of Escape (ep2, one wave) by both players. */
async function saveRun(seconds: number, extra: object = {}) {
	const sessionId = new mongoose.Types.ObjectId();
	const completedAt = new Date(Date.now() - 60_000);
	await NovusMissionCompletionModel.collection.insertMany(
		[PLAYER, NO_PROFILE].map((steamId) => ({
			completedAt,
			map: "mvm_ma_ep2_3_v4",
			popfile: "mvm_ma_ep2_3_v4_int_default",
			sessionId,
			steamId,
			teamSize: 2,
			time: seconds,
			unranked: "",
			waves: 1,
			wavesPlayed: 1,
			x1000: false,
			...extra,
		}))
	);
}

describe("GET /leaderboards/missions", () => {
	test("an empty board is a 200 with no rows", async () => {
		const res = await get();
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const body = (await res.json()) as MissionTimesBoard;
		expect(body.items).toEqual([]);
		expect(body.mission.id).toBe("ep1");
	});

	test.each(["?mission=ep99", "?mission=ep2&x1000=yes"])(
		"%s is a 400",
		async (query) => {
			const res = await get(query);
			expect(res.status).toBe(400);
			expect(await res.json()).toMatchObject({
				error: { code: "VALIDATION_ERROR" },
			});
		}
	);

	test("unranked runs and rows without the field stay out", async () => {
		await saveRun(100, { unranked: "settings" });
		await saveRun(101, { unranked: undefined });
		expect((await read("?mission=ep2")).items).toEqual([]);
	});

	test("?x1000=1 is the board of x1000 runs", async () => {
		await saveRun(420);
		await saveRun(500, { creditGrade: "B", stars: 2, x1000: true });
		const body = await read("?mission=ep2&x1000=1");
		expect(() => missionTimesResponse.parse(body)).not.toThrow();
		expect(body.x1000).toBe(true);
		expect(body.items.map((r) => r.seconds)).toEqual([500]);
		const normal = await read("?mission=ep2");
		expect(normal.items.map((r) => r.seconds)).toEqual([420]);
	});

	test("the best time of a team, as documented", async () => {
		await ProfileModel.create({
			name: "Ada",
			steamId: PLAYER,
			userId: new mongoose.Types.ObjectId(),
		});
		await saveRun(420);
		await saveRun(312);
		const body = await read("?mission=ep2");
		expect(() => missionTimesResponse.parse(body)).not.toThrow();
		expect(body.mission).toEqual({
			bestSeconds: 312,
			id: "ep2",
			name: "Escape",
			x1000BestSeconds: null,
		});
		expect(body.items).toHaveLength(1);
		expect(body.items[0]).toMatchObject({ rank: 1, seconds: 312 });
		expect(
			body.items[0]?.players.map((p) => [p.steamId, p.player?.name ?? null])
		).toEqual([
			[PLAYER, "Ada"],
			[NO_PROFILE, null],
		]);
		expect((await read("?mission=ep3")).items).toEqual([]);
	});
});
