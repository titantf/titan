// bun test apps/server/src/services/stats/mission-times.test.ts
// The MvM records (#1443): which missions are listed, which runs and waves
// count, a board per mission, difficulty, team size and season, one best time
// per team, the best time of each wave, and indexed reads.
import { describe, expect, test } from "bun:test";
import {
	NovusMissionCompletionModel,
	NovusWaveModel,
	SeasonModel,
} from "@hype/db";

import { profiledReads, readsOn } from "../../testing/plan-checks";
import { clearCache } from "./cache";
import { nameFromFile } from "./mission-names";
import { missionId, missionTimesList } from "./mission-records";
import {
	bestPerTeam,
	type MissionRun,
	missionTimesBoard,
	toRun,
} from "./mission-times";
import {
	ago,
	makeProfile,
	ObjectId,
	setupStatsDatabase,
} from "./stats.fixtures";

setupStatsDatabase();

const COALTOWN = "mvm_coaltown";
const ADVANCED = "mvm_coaltown_advanced";
const EP2 = "mvm_ma_ep2_3_v4";
const DAY = 86_400_000;
const REASONS = ["cheats", "skipped", "admin", "cash", "settings", "late"];
const sid = (n: number) => String(76_561_198_600_000_000n + BigInt(n));

const run = (seconds: number, players: number[], daysAgo = 1): MissionRun => ({
	completedAt: new Date(Date.UTC(2026, 11, 20 - daysAgo)),
	players: players.map((n) => ({ steamId: sid(n) })),
	seconds,
	sessionId: new ObjectId(),
	teamSize: players.length,
});

interface Saved {
	at?: Date;
	extra?: Record<string, unknown>;
	map?: string;
	players?: number[];
	popfile?: string;
	sessionId?: InstanceType<typeof ObjectId>;
	/** `null`: a row older than the rules, without the field. */
	unranked?: string | null;
	x1000?: boolean;
}

/** The fields a run and a wave share, one row per player. */
const rowsOf = ({
	extra = {},
	map = COALTOWN,
	players = [1, 2],
	popfile = ADVANCED,
	sessionId = new ObjectId(),
	unranked = "",
	x1000 = false,
}: Saved) =>
	players.map((n) => ({
		map,
		popfile,
		sessionId,
		steamId: sid(n),
		teamSize: players.length,
		x1000,
		...(unranked === null ? {} : { unranked }),
		...extra,
	}));

/** One finished run, a row per player with the recorder's field names. */
const saveRun = (seconds: number, saved: Saved = {}) => {
	// One moment for the whole team, as the recorder saves it.
	const completedAt = saved.at ?? ago(DAY);
	return NovusMissionCompletionModel.collection.insertMany(
		rowsOf(saved).map((row) => ({ completedAt, time: seconds, ...row }))
	);
};

/** One wave, won unless `extra` says so. */
const saveWave = (wave: number, seconds: number, saved: Saved = {}) => {
	const playedAt = saved.at ?? ago(DAY);
	return NovusWaveModel.collection.insertMany(
		rowsOf(saved).map((row) => ({
			playedAt,
			success: true,
			time: seconds,
			wave,
			...row,
		}))
	);
};

const board = (
	mission: string,
	wanted: Omit<Parameters<typeof missionTimesBoard>[0], "mission"> = {}
) => missionTimesBoard({ mission, ...wanted }, () => Promise.resolve());

const secondsOf = (rows: { seconds: number }[]) => rows.map((r) => r.seconds);

describe("names", () => {
	test("a map's own mission is named like the map", () => {
		expect(missionId({ map: "MVM_Coaltown", popfile: "" })).toBe(COALTOWN);
		expect(missionId({ map: COALTOWN, popfile: "MVM_Coaltown_Advanced" })).toBe(
			ADVANCED
		);
	});

	test("an old popfile name is the mission it became", () => {
		expect(missionId({ map: EP2, popfile: "" })).toBe(`${EP2}_int_default`);
		expect(
			missionId({ map: COALTOWN, popfile: "mvm_coaltown_30wave_v30.pop" })
		).toBe("mvm_coaltown_nor_30wave_v30");
	});

	test("a mission no list knows is named from its file", () => {
		expect(nameFromFile("mvm_x", "mvm_x_exp_night_shift")).toBe("Night Shift");
		expect(nameFromFile("mvm_x", "mvm_x_expert")).toBe("Expert");
		expect(nameFromFile("mvm_x", "mvm_x")).toBe("X");
		expect(nameFromFile("mvm_x", "mvm_x_adv_road_to_the_end")).toBe(
			"Road to the End"
		);
	});
});

describe("order", () => {
	test("each team once with its best time, faster first, then the earlier", () => {
		const rows = bestPerTeam([
			run(300, [1, 2]),
			run(200, [1, 2]),
			run(200, [3], 5),
			run(250, [1]),
		]);
		expect(rows.map((r) => [r.seconds, r.players.length])).toEqual([
			[200, 1],
			[200, 2],
			[250, 1],
		]);
	});

	test("25 teams at most", () => {
		const teams = Array.from({ length: 30 }, (_, i) => run(100 + i, [i]));
		expect(bestPerTeam(teams)).toHaveLength(25);
	});

	test("a run lists each player once, lowest SteamID first", () => {
		const sessionId = new ObjectId();
		const row = { completedAt: new Date(0), time: 300 };
		expect(
			toRun(sessionId, [
				{ ...row, steamId: sid(2), waves: 10, wavesPlayed: 7 },
				{ ...row, steamId: sid(1) },
				{ ...row, steamId: sid(2), waves: 10, wavesPlayed: 7 },
			])
		).toEqual({
			completedAt: new Date(0),
			players: [{ steamId: sid(1) }, { steamId: sid(2), wavesPlayed: 7 }],
			seconds: 300,
			sessionId,
			teamSize: 2,
			waves: 10,
		});
	});
});

describe("missions", () => {
	test("every map of the servers' lists is there before anyone played", async () => {
		const { items, map, maps } = await missionTimesList();
		expect(items).toEqual([]);
		expect(map).toBeNull();
		expect(maps.find((m) => m.map === COALTOWN)).toMatchObject({ timed: 0 });
		expect(maps.some((m) => m.map === EP2)).toBe(true);
	});

	test("a map's missions, the ones with a time first, by their names", async () => {
		await saveRun(300);
		const { items, map, maps } = await missionTimesList("MVM_Coaltown");
		expect(map).toBe(COALTOWN);
		expect(maps[0]).toMatchObject({ map: COALTOWN, timed: 1 });
		expect(items[0]).toMatchObject({
			bestSeconds: 300,
			id: ADVANCED,
			map: COALTOWN,
			name: "Ctrl+Alt+Destruction",
			runs: 1,
			tier: "advanced",
			x1000BestSeconds: null,
		});
		expect(items.find((m) => m.id === COALTOWN)?.name).toBe("Crash Course");
		expect((await missionTimesList("mvm_nowhere")).items).toEqual([]);
	});

	test("a played mission no list knows has records too", async () => {
		await saveRun(300, { map: "mvm_new", popfile: "mvm_new_adv_night_shift" });
		await saveWave(1, 60, { map: "mvm_newer", popfile: "" });
		const { items, maps } = await missionTimesList();
		expect(items).toHaveLength(1);
		expect(items[0]).toMatchObject({ map: "mvm_new", name: "Night Shift" });
		// Nobody finished it, but a wave was won there.
		expect(maps.find((m) => m.map === "mvm_newer")).toEqual({
			map: "mvm_newer",
			missions: 1,
			timed: 0,
		});
	});

	test("an episode's own mission has the episode's name", async () => {
		expect((await board(`${EP2}_int_default`)).mission.name).toBe("Escape");
	});
});

describe("board", () => {
	test("a mission nobody finished is an empty board", async () => {
		const body = await board(ADVANCED);
		expect(body).toMatchObject({
			items: [],
			season: null,
			team: null,
			teams: [],
			waves: [],
			x1000: false,
		});
		expect(body.mission).toMatchObject({ bestSeconds: null, id: ADVANCED });
		expect(body.missions.length).toBeGreaterThan(5);
	});

	test("an unknown mission or season is a 404", async () => {
		await expect(board("mvm_nowhere")).rejects.toMatchObject({ status: 404 });
		await expect(board(ADVANCED, { season: 9 })).rejects.toMatchObject({
			status: 404,
		});
	});

	test("a mission with only unranked runs has its page", async () => {
		const popfile = "adv_night_shift";
		await saveRun(300, { map: "koth_new", popfile, unranked: "cash" });
		expect(await board(popfile)).toMatchObject({
			items: [],
			mission: { bestSeconds: null, map: "koth_new", runs: 0 },
		});
	});

	test("the team, time and date of a run", async () => {
		await makeProfile({ name: "Ada", steamId: sid(1) });
		await saveRun(300, { extra: { waves: 6 } });
		const [row] = (await board(ADVANCED)).items;
		expect(row).toMatchObject({
			rank: 1,
			seconds: 300,
			teamSize: 2,
			waves: 6,
			waveTimes: [],
		});
		expect(row?.players.map((p) => [p.steamId, p.player?.name])).toEqual([
			[sid(1), "Ada"],
			[sid(2), undefined],
		]);
		expect(Number.isNaN(Date.parse(row?.completedAt ?? ""))).toBe(false);
		for (const key of ["creditGrade", "sessionId", "stars"]) {
			expect(row).not.toHaveProperty(key);
		}
	});

	test("unranked runs and rows older than the rules have no rank", async () => {
		await saveRun(100, { unranked: null });
		await saveWave(1, 10, { unranked: null });
		await Promise.all(
			REASONS.flatMap((unranked, i) => [
				saveRun(101 + i, { unranked }),
				saveWave(1, 11 + i, { unranked }),
			])
		);
		await saveRun(-1);
		await saveRun(43_200);
		await saveRun(110, { popfile: "" });
		expect(await board(ADVANCED)).toMatchObject({ items: [], waves: [] });
		await saveRun(300);
		clearCache();
		const { items, mission } = await board(ADVANCED);
		expect(secondsOf(items)).toEqual([300]);
		expect(mission).toMatchObject({ bestSeconds: 300, runs: 1 });
	});

	test("runs under an old name of the mission are on its board", async () => {
		await saveRun(300, { popfile: "mvm_coaltown_30wave_v30" });
		await saveRun(200, {
			players: [3],
			popfile: "mvm_coaltown_nor_30wave_v30",
		});
		const { items } = await board("mvm_coaltown_30wave_v30");
		expect(secondsOf(items)).toEqual([200, 300]);
	});

	test("x1000 is a board of its own, opened alone when it is the only one", async () => {
		await saveRun(200, { x1000: true });
		expect(await board(ADVANCED)).toMatchObject({
			items: [{ seconds: 200 }],
			x1000: true,
		});
		await saveRun(300);
		clearCache();
		const normal = await board(ADVANCED);
		expect(normal.x1000).toBe(false);
		expect(secondsOf(normal.items)).toEqual([300]);
		expect(normal.mission).toMatchObject({
			bestSeconds: 300,
			x1000BestSeconds: 200,
		});
		expect(secondsOf((await board(ADVANCED, { x1000: true })).items)).toEqual([
			200,
		]);
	});

	test("the extended upgrades have boards of their own, x1000 or not", async () => {
		const extra = { extendedUpgrades: true };
		await saveRun(200, { extra });
		await saveWave(1, 40, { extra });
		expect(await board(ADVANCED)).toMatchObject({
			extended: true,
			items: [{ seconds: 200 }],
			teams: [2],
			waves: [{ seconds: 40 }],
			x1000: false,
		});
		// A row without the field, and one that says no, are the same.
		await saveRun(300);
		await saveRun(280, { extra: { extendedUpgrades: false }, players: [3] });
		await saveRun(270, { unranked: null });
		await saveWave(1, 60);
		await saveRun(150, { extra, players: [4], x1000: true });
		clearCache();
		const normal = await board(ADVANCED);
		expect(normal).toMatchObject({ extended: false, teams: [1, 2] });
		expect(secondsOf(normal.items)).toEqual([280, 300]);
		expect(secondsOf(normal.waves)).toEqual([60]);
		expect(normal.mission).toMatchObject({
			bestSeconds: 280,
			extendedBestSeconds: 200,
			extendedX1000BestSeconds: 150,
			runs: 4,
			x1000BestSeconds: null,
		});
		const own = await board(ADVANCED, { extended: true });
		expect(secondsOf(own.items)).toEqual([200]);
		expect(secondsOf(own.waves)).toEqual([40]);
		expect(own.older).toEqual([]);
		const both = await board(ADVANCED, { extended: true, x1000: true });
		expect(both).toMatchObject({ extended: true, teams: [1], x1000: true });
		expect(secondsOf(both.items)).toEqual([150]);
		expect((await board(ADVANCED, { x1000: true })).items).toEqual([]);
	});

	test("a team size of its own, solo included", async () => {
		await saveRun(300, { players: [1] });
		await saveRun(200, { players: [1, 2, 3] });
		await saveWave(1, 50, { players: [1] });
		await saveWave(1, 40, { players: [1, 2, 3] });
		const any = await board(ADVANCED);
		expect(any.teams).toEqual([1, 3]);
		expect(secondsOf(any.items)).toEqual([200, 300]);
		expect(secondsOf(any.waves)).toEqual([40]);
		const solo = await board(ADVANCED, { team: 1 });
		expect(secondsOf(solo.items)).toEqual([300]);
		expect(secondsOf(solo.waves)).toEqual([50]);
	});

	test("a season shows what was finished in it", async () => {
		await SeasonModel.collection.insertMany([
			{
				endsAt: ago(DAY * 10),
				name: "One",
				number: 1,
				startsAt: ago(DAY * 20),
			},
			{ endsAt: ago(-DAY), name: "Two", number: 2, startsAt: ago(DAY * 10) },
		]);
		await saveRun(200, { at: ago(DAY * 15), players: [3] });
		await saveRun(300);
		await saveWave(1, 40, { at: ago(DAY * 15) });
		await saveWave(1, 50);
		const now = await board(ADVANCED, { season: 2 });
		expect(now.season).toBe(2);
		expect(now.seasons.map((s) => s.name)).toEqual(["Two", "One"]);
		expect(secondsOf(now.items)).toEqual([300]);
		expect(secondsOf(now.waves)).toEqual([50]);
		const before = await board(ADVANCED, { season: 1 });
		expect(secondsOf(before.items)).toEqual([200]);
		expect(secondsOf(before.waves)).toEqual([40]);
	});

	test("stars, grade and who joined midway", async () => {
		await saveRun(1500, {
			extra: {
				creditGrade: "A+",
				stars: 3,
				waves: 10,
				wavesPlayed: 7,
			},
		});
		const [row] = (await board(ADVANCED)).items;
		expect(row).toMatchObject({ creditGrade: "A+", lostTries: 0, stars: 3 });
		expect(row?.players.map((p) => p.wavesPlayed)).toEqual([7, 7]);
	});
});

describe("waves", () => {
	test("a run has the time and stars of each wave it won", async () => {
		const sessionId = new ObjectId();
		await saveRun(300, { sessionId });
		await saveWave(2, 90, { extra: { stars: 4 }, sessionId });
		await saveWave(1, 20, { extra: { success: false }, sessionId });
		await saveWave(1, 60, { sessionId });
		await saveWave(1, 30);
		const [row] = (await board(ADVANCED)).items;
		expect(row?.waveTimes).toEqual([
			{ seconds: 60, wave: 1 },
			{ seconds: 90, stars: 4, wave: 2 },
		]);
	});

	test("a lost try counts once for the team", async () => {
		const sessionId = new ObjectId();
		const lost = { extra: { success: false }, sessionId };
		await saveRun(300, { sessionId });
		await saveWave(1, 60, { sessionId });
		await saveWave(2, 20, { ...lost, at: ago(5000) });
		await saveWave(2, 30, { ...lost, at: ago(4000) });
		await saveWave(2, 90, { at: ago(3000), sessionId });
		const [row] = (await board(ADVANCED)).items;
		expect(row?.lostTries).toBe(2);
		expect(row?.waveTimes.map((w) => w.seconds)).toEqual([60, 90]);
	});

	test("the best of each wave, with who won it, also without a finish", async () => {
		await makeProfile({ name: "Ada", steamId: sid(3) });
		await saveWave(1, 60);
		await saveWave(1, 50, { extra: { stars: 5 }, players: [3] });
		await saveWave(1, 10, { extra: { success: false } });
		await saveWave(2, 90);
		const { items, waves } = await board(ADVANCED);
		expect(items).toEqual([]);
		expect(waves).toMatchObject([
			{ seconds: 50, stars: 5, teamSize: 1, wave: 1 },
			{ seconds: 90, teamSize: 2, wave: 2 },
		]);
		expect(waves[0]?.players.map((p) => p.player?.name)).toEqual(["Ada"]);
		expect(waves[1]?.players.map((p) => p.steamId)).toEqual([sid(1), sid(2)]);
	});
});

test("every read is served by an index", async () => {
	await Promise.all([
		NovusMissionCompletionModel.createIndexes(),
		NovusWaveModel.createIndexes(),
	]);
	const sessionId = new ObjectId();
	await saveRun(300, { sessionId });
	await saveWave(1, 60, { sessionId });
	await saveRun(200, { unranked: "cheats" });
	await saveWave(1, 50, { unranked: "cheats" });
	const ops = await profiledReads(async () => {
		await board(ADVANCED);
	});
	for (const [name, count] of [
		["novus_mission_completions", 5],
		["novus_waves", 4],
	] as const) {
		const reads = readsOn(ops, name);
		expect(reads).toHaveLength(count);
		for (const op of reads) {
			expect(op.planSummary ?? "").toStartWith("IXSCAN");
			// The ranked run's two rows, never the others.
			expect(op.docsExamined ?? 0).toBeLessThanOrEqual(2);
		}
	}
});
