// HTTP-level checks of GET /api/stats/leaderboards/missions and its board
// (#1443): open to everybody, cacheable, as documented, and plain when empty.
//   cd apps/server && bun test src/routes/stats-missions.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	MissionRunDetail,
	MissionRunList,
} from "@hype/contracts/mission-runs";
import type { MissionStars } from "@hype/contracts/mission-stars";
import type {
	MissionTimesBoard,
	MissionTimesList,
} from "@hype/contracts/mission-times";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	mongoose,
	NovusMissionCompletionModel,
	NovusStarRewardModel,
	NovusStarTimesModel,
	NovusWaveModel,
	ProfileModel,
} = await import("@hype/db");
const { createApp } = await import("../app");
const { clearCache } = await import("../services/stats/cache");
const { myMissionStars } = await import("../services/stats/mission-stars");
const { missionTimesListResponse, missionTimesResponse } = await import(
	"./stats/mission-schemas"
);

const { missionRunListResponse, missionRunResponse } = await import(
	"./stats/mission-run-schemas"
);
const { missionStarsResponse, myMissionStarsResponse } = await import(
	"./stats/mission-star-schemas"
);

const app = createApp();
const PATH = "/api/stats/leaderboards/missions";
const BOARD = `${PATH}/board?mission=mvm_coaltown`;
const PLAYER = "76561198700000001";
const NO_PROFILE = "76561198700000002";

const read = async <T>(path: string) =>
	(await (await app.request(path)).json()) as T;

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
		[
			NovusMissionCompletionModel,
			NovusStarRewardModel,
			NovusStarTimesModel,
			NovusWaveModel,
			ProfileModel,
		].map((model) => model.collection.deleteMany({}))
	);
});

/** A ranked run of Crash Course (one wave) by both players. */
async function saveRun(seconds: number, extra: object = {}) {
	const shared = {
		map: "mvm_coaltown",
		popfile: "",
		sessionId: new mongoose.Types.ObjectId(),
		teamSize: 2,
		time: seconds,
		unranked: "",
		x1000: false,
		...extra,
	};
	const at = new Date(Date.now() - 60_000);
	const players = [PLAYER, NO_PROFILE];
	await NovusMissionCompletionModel.collection.insertMany(
		players.map((steamId) => ({
			...shared,
			completedAt: at,
			steamId,
			waves: 1,
			wavesPlayed: 1,
		}))
	);
	await NovusWaveModel.collection.insertMany(
		players.map((steamId) => ({
			...shared,
			playedAt: at,
			steamId,
			success: true,
			wave: 1,
		}))
	);
	return String(shared.sessionId);
}

describe("GET /leaderboards/missions", () => {
	test("a map's missions without a time are a 200", async () => {
		const res = await app.request(`${PATH}?map=mvm_coaltown`);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const body = (await res.json()) as MissionTimesList;
		expect(() => missionTimesListResponse.parse(body)).not.toThrow();
		expect(body.items.length).toBeGreaterThan(0);
		expect(body.items.every((m) => m.bestSeconds === null)).toBe(true);
	});

	test("without a map the missions with a time", async () => {
		expect((await read<MissionTimesList>(PATH)).items).toEqual([]);
		clearCache();
		await saveRun(420);
		const { items } = await read<MissionTimesList>(PATH);
		expect(items.map((m) => [m.id, m.bestSeconds])).toEqual([
			["mvm_coaltown", 420],
		]);
	});
});

describe("the stars of the missions", () => {
	const STARS = `${PATH}/stars?mission=mvm_coaltown`;
	const row = {
		clears: 50,
		day: "2026-01-01",
		map: "mvm_coaltown",
		popfile: "",
		x1000: false,
	};

	const SIZES = Array.from({ length: 10 }, (_, i) => i + 1);

	test("a mission nobody played has estimated star times for every team size", async () => {
		const res = await app.request(STARS);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const { teams, ...rest } = (await res.json()) as MissionStars;
		expect(rest).toEqual({
			extended: false,
			groups: [{ extended: false, x1000: false }],
			map: "mvm_coaltown",
			mission: "mvm_coaltown",
			x1000: false,
		});
		expect(teams.map((team) => team.teamSize)).toEqual(SIZES);
		for (const { clears, estimated, times } of teams) {
			expect({ clears, estimated }).toEqual({ clears: 0, estimated: true });
			expect([...times].sort((a, b) => a - b)).toEqual(times);
			expect(times[0]).toBeGreaterThan(0);
		}
	});

	test("the star times per team size and difficulty, as documented", async () => {
		await NovusStarTimesModel.create([
			{ ...row, teamSize: 6, times: [100, 200, 300, 400] },
			{ ...row, teamSize: 1, times: [500, 600, 700, 800] },
			{ ...row, teamSize: 1, times: [900, 1000, 1100, 1200], x1000: true },
			// Too few clears and no robots: still estimated.
			{ ...row, clears: 2, teamSize: 3, times: [10, 20, 30, 40] },
		]);
		const body = await read<MissionStars>(STARS);
		expect(() => missionStarsResponse.parse(body)).not.toThrow();
		expect(body.teams.map((team) => team.teamSize)).toEqual(SIZES);
		expect(body.teams.filter((team) => !team.estimated)).toMatchObject([
			{ clears: 50, teamSize: 1, times: [500, 600, 700, 800] },
			{ clears: 50, teamSize: 6, times: [100, 200, 300, 400] },
		]);
		expect(body.teams[2]).toMatchObject({ clears: 2, estimated: true });
		expect(body.groups).toEqual([
			{ extended: false, x1000: false },
			{ extended: false, x1000: true },
		]);
		const hard = await read<MissionStars>(`${STARS}&x1000=1&team=1`);
		expect(hard).toMatchObject({ extended: false, x1000: true });
		expect(hard.teams.map((team) => team.times)).toEqual([
			[900, 1000, 1100, 1200],
		]);
		expect((await read<MissionStars>(`${STARS}&team=2`)).teams).toMatchObject([
			{ clears: 0, estimated: true, teamSize: 2 },
		]);
	});

	test("the most stars of the ranked runs, everybody's and a player's own", async () => {
		await saveRun(420, { stars: 2 });
		await saveRun(300, { stars: 4 });
		await saveRun(200, { stars: 5, unranked: "cheats" });
		await saveRun(500, { extendedUpgrades: true });
		const list = await read<MissionTimesList>(PATH);
		expect(() => missionTimesListResponse.parse(list)).not.toThrow();
		expect(list.items.map((m) => m.stars)).toEqual([{ bestSeconds: 4 }]);
		const mine = await myMissionStars(PLAYER);
		expect(() => myMissionStarsResponse.parse(mine)).not.toThrow();
		expect(mine.items).toEqual([
			{ id: "mvm_coaltown", paid: [], stars: { bestSeconds: 4 } },
		]);
		expect((await myMissionStars("76561198700000003")).items).toEqual([]);
	});

	test("the chests a player got, also of a mission with a new name", async () => {
		await saveRun(300, { stars: 4 });
		const chest = { chest: "Common", paidAt: new Date(), steamId: PLAYER };
		await NovusStarRewardModel.create([
			{ ...chest, map: "mvm_coaltown", mission: "mvm_coaltown", star: 3 },
			{ ...chest, map: "mvm_coaltown", mission: "mvm_coaltown", star: 2 },
			// The chest of the whole map is no star of a mission.
			{ ...chest, map: "mvm_coaltown", mission: "", star: 5 },
			{
				...chest,
				map: "mvm_alps",
				mission: "mvm_alps_solo_one_mann_army",
				star: 2,
			},
		]);
		expect((await myMissionStars(PLAYER)).items).toEqual([
			{ id: "mvm_alps_int_solo_one_mann_army", paid: [2], stars: {} },
			{ id: "mvm_coaltown", paid: [2, 3], stars: { bestSeconds: 4 } },
		]);
	});

	test("runs without stars leave them out", async () => {
		await saveRun(420);
		const { items } = await read<MissionTimesList>(PATH);
		expect(items).toHaveLength(1);
		expect(items[0]).not.toHaveProperty("stars");
	});

	test("your own stars need a sign-in", async () => {
		expect((await app.request(`${PATH}/mine`)).status).toBe(401);
	});

	test.each([
		[`${PATH}/stars`, 400],
		[`${STARS}&team=0`, 400],
		[`${STARS}&x1000=yes`, 400],
		[`${PATH}/stars?mission=mvm_nowhere`, 404],
	])("%s is a %i", async (path, status) => {
		expect((await app.request(path)).status).toBe(status);
	});
});

describe("GET /leaderboards/missions/board", () => {
	test("an empty board is a 200 with no rows", async () => {
		const res = await app.request(BOARD);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const body = (await res.json()) as MissionTimesBoard;
		expect(body.items).toEqual([]);
		expect(body.mission.name).toBe("Crash Course");
	});

	test("a mission nobody knows is a 404", async () => {
		const res = await app.request(`${PATH}/board?mission=mvm_nowhere`);
		expect(res.status).toBe(404);
		expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
	});

	test.each([
		`${PATH}/board`,
		`${BOARD}&x1000=yes`,
		`${BOARD}&extended=yes`,
		`${BOARD}&team=0`,
		`${BOARD}&version=2`,
		`${BOARD}&version=new:1`,
	])("%s is a 400", async (path) => {
		const res = await app.request(path);
		expect(res.status).toBe(400);
		expect(await res.json()).toMatchObject({
			error: { code: "VALIDATION_ERROR" },
		});
	});

	test("?x1000=1 is the board of x1000 runs", async () => {
		await saveRun(420);
		await saveRun(500, { creditGrade: "B", stars: 2, x1000: true });
		const body = await read<MissionTimesBoard>(`${BOARD}&x1000=1`);
		expect(() => missionTimesResponse.parse(body)).not.toThrow();
		expect(body.x1000).toBe(true);
		expect(body.items.map((r) => r.seconds)).toEqual([500]);
		const normal = await read<MissionTimesBoard>(BOARD);
		expect(normal.items.map((r) => r.seconds)).toEqual([420]);
	});

	test("?extended=1 is the board of runs with the extended upgrades", async () => {
		await saveRun(420);
		await saveRun(500, { extendedUpgrades: true });
		const body = await read<MissionTimesBoard>(`${BOARD}&extended=1`);
		expect(() => missionTimesResponse.parse(body)).not.toThrow();
		expect(body).toMatchObject({ extended: true, x1000: false });
		expect(body.items.map((r) => r.seconds)).toEqual([500]);
		const normal = await read<MissionTimesBoard>(`${BOARD}&extended=0`);
		expect(normal.items.map((r) => r.seconds)).toEqual([420]);
	});

	test("?version= is the board of one version, as documented", async () => {
		await saveRun(420, {
			listVersions: ["x1000:1", "x1000-mvm:0"],
			missionHash: "3fa9c01e",
			serverVersion: "3.2.2.793",
			x1000: true,
		});
		await saveRun(500, { listVersions: ["x1000:2"], x1000: true });
		const body = await read<MissionTimesBoard>(
			`${BOARD}&x1000=1&version=x1000:2`
		);
		expect(() => missionTimesResponse.parse(body)).not.toThrow();
		expect(body.items.map((r) => r.seconds)).toEqual([500]);
		const all = await read<MissionTimesBoard>(`${BOARD}&x1000=1&team=2`);
		expect(() => missionTimesResponse.parse(all)).not.toThrow();
		expect(all.items[0]?.versions).toMatchObject({ server: "3.2.2.793" });
	});

	test("the best time of a team and of a wave, as documented", async () => {
		await ProfileModel.create({
			name: "Ada",
			steamId: PLAYER,
			userId: new mongoose.Types.ObjectId(),
		});
		await saveRun(420);
		await saveRun(312);
		const body = await read<MissionTimesBoard>(`${BOARD}&team=2`);
		expect(() => missionTimesResponse.parse(body)).not.toThrow();
		expect(body.items).toHaveLength(1);
		expect(body.items[0]).toMatchObject({
			lostTries: 0,
			rank: 1,
			seconds: 312,
			waveTimes: [{ seconds: 312, wave: 1 }],
		});
		expect(body.waves.map((w) => [w.wave, w.seconds])).toEqual([[1, 312]]);
		expect(
			body.items[0]?.players.map((p) => [p.steamId, p.player?.name ?? null])
		).toEqual([
			[PLAYER, "Ada"],
			[NO_PROFILE, null],
		]);
	});
});

describe("GET /leaderboards/missions/runs", () => {
	const RUNS = `${PATH}/runs`;

	test("no runs yet are a 200 with nothing to pick", async () => {
		const res = await app.request(RUNS);
		expect(res.status).toBe(200);
		expect(res.headers.get("cache-control")).toStartWith("public");
		expect(await res.json()).toEqual({
			items: [],
			maps: [],
			missions: [],
			page: 1,
			pages: 1,
			servers: [],
			teams: [],
			total: 0,
		});
	});

	test("the runs and one of them, as documented", async () => {
		const id = await saveRun(420, { classes: [7], creditGrade: "A", stars: 3 });
		const body = await read<MissionRunList>(`${RUNS}?q=crash&class=medic`);
		expect(() => missionRunListResponse.parse(body)).not.toThrow();
		expect(body).toMatchObject({ maps: ["mvm_coaltown"], total: 1 });
		expect(body.items[0]).toMatchObject({
			id,
			mission: { id: "mvm_coaltown", name: "Crash Course" },
			mode: "normal",
			seconds: 420,
			status: "ranked",
		});
		const res = await app.request(`${RUNS}/${id}`);
		expect(res.headers.get("cache-control")).toStartWith("public");
		const run = (await res.json()) as MissionRunDetail;
		expect(() => missionRunResponse.parse(run)).not.toThrow();
		expect(run.tries).toHaveLength(1);
		expect(run.players.map((p) => p.classes)).toEqual([["medic"], ["medic"]]);
	});

	test("the runs of one player, as documented", async () => {
		const id = await saveRun(420);
		const body = await read<MissionRunList>(`${RUNS}?player=${PLAYER}&best=1`);
		expect(() => missionRunListResponse.parse(body)).not.toThrow();
		expect(body.items).toMatchObject([{ id, personalBest: true, rank: 1 }]);
		const nobody = await read<MissionRunList>(
			`${RUNS}?player=76561198999999999`
		);
		expect(nobody).toMatchObject({ items: [], maps: [], total: 0 });
	});

	test("a run nobody finished is a 404", async () => {
		const res = await app.request(`${RUNS}/0123456789abcdef01234567`);
		expect(res.status).toBe(404);
		expect(await res.json()).toMatchObject({ error: { code: "NOT_FOUND" } });
	});

	test.each([
		`${RUNS}/nope`,
		`${RUNS}?best=2`,
		`${RUNS}?class=civilian`,
		`${RUNS}?mode=hard`,
		`${RUNS}?page=0`,
		`${RUNS}?player=ada`,
		`${RUNS}?server=nope`,
		`${RUNS}?tier=hard`,
	])("%s is a 400", async (path) => {
		const res = await app.request(path);
		expect(res.status).toBe(400);
		expect(await res.json()).toMatchObject({
			error: { code: "VALIDATION_ERROR" },
		});
	});
});
