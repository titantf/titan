// MvM star times (#1483) end to end: the times of a mission and its waves, and the
// runs that are rated again.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import type {
	MissionStars,
	MissionStarTimes,
} from "@hype/contracts/mission-stars";
import {
	NovusMissionCompletionModel,
	NovusStarTimesModel,
	NovusWaveModel,
} from "@hype/db";
import type { MvmStarTimesResponse } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearCache } from "../../stats/cache";
import {
	A,
	B,
	clears,
	complete,
	FAST,
	FIELD,
	known,
	LOAD,
	LOAD_TIMES,
	mvmServer,
	playWaves,
	RUN,
	run,
	tenClears,
	WAVES,
	xpOf,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { rateAgain } from "./mvm-rate-again";
import { updateStarTimes } from "./mvm-star-times";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusStarTimes",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

const server = () => mvmServer(app);

describe("mvm star times", () => {
	const read = async (sim: SimServer, extra: Record<string, unknown> = {}) => {
		const res = await sim.request("POST", "/mvm/star-times", {
			...FIELD,
			...extra,
		});
		expect(res.status).toBe(200);
		return (await res.json()) as MvmStarTimesResponse;
	};
	const none = {
		best: [],
		bestMs: [],
		estimated: false,
		holders: [],
		mission: { best: 100, bestMs: 0, holder: "" },
		missionXpPercent: 100,
		players: [],
		waves: [],
	};

	test("too few clears and an unreadable mission give no star times", async () => {
		const sim = await server();
		await clears(tenClears.slice(1));
		expect(await updateStarTimes()).toEqual({ missions: 1, updated: 1 });
		expect(await updateStarTimes()).toEqual({ missions: 1, updated: 0 });
		expect(await read(sim)).toEqual({
			...none,
			clears: 9,
			mission: { best: 200, bestMs: 0, holder: "" },
			times: [],
		});
	});

	test("the first ones are those of the clears", async () => {
		const sim = await server();
		await clears(tenClears);
		expect(await updateStarTimes()).toEqual({ missions: 1, updated: 1 });
		expect(await read(sim)).toEqual({
			...none,
			clears: 10,
			times: [400, 600, 800, 1000],
		});
	});

	test("with faster clears they get stricter by one small step a day", async () => {
		const sim = await server();
		await known();
		await clears(tenClears); // asks for 400, 600, 800, 1000
		const day = (n: number) => new Date(Date.UTC(2027, 0, n, 4, 40));
		expect(await updateStarTimes(day(1))).toEqual({ missions: 1, updated: 1 });
		const first = { ...none, clears: 10, times: [1368, 1710, 2052, 2736] };
		expect(await read(sim)).toEqual(first);
		// Again on the same day: nothing.
		expect(await updateStarTimes(day(1))).toEqual({ missions: 1, updated: 0 });
		expect(await read(sim)).toEqual(first);
		await updateStarTimes(day(2));
		expect((await read(sim)).times).toEqual([1299, 1624, 1949, 2599]);
	});

	test("easier times count at once, and the stars already given stay", async () => {
		await clears(tenClears.map((s) => s * 10)); // asks for 4000, 6000, 8000, 10000
		await NovusMissionCompletionModel.updateMany({}, { $set: { stars: 2 } });
		await updateStarTimes();
		expect(await NovusStarTimesModel.findOne(FIELD).lean()).toMatchObject({
			clears: 10,
			times: [4000, 6000, 8000, 10_000],
		});
		expect(await NovusMissionCompletionModel.countDocuments({ stars: 2 })).toBe(
			10
		);
	});

	test("a run counts once however many players it had; unranked runs never", async () => {
		await clears(tenClears.slice(0, 9));
		const [one] = await NovusMissionCompletionModel.find({}).lean();
		const row = {
			...FIELD,
			completedAt: new Date(),
			steamId: B,
			time: 50,
			waves: WAVES,
		};
		await NovusMissionCompletionModel.insertMany([
			{ ...row, sessionId: one?.sessionId, unranked: "" },
			{ ...row, sessionId: "c".repeat(24), unranked: "cheats" },
		]);
		await updateStarTimes();
		expect(await NovusStarTimesModel.findOne(FIELD).lean()).toMatchObject({
			clears: 9,
			times: [400, 600, 800, 900],
		});
	});

	test("the extended upgrades have star times and best times of their own", async () => {
		const sim = await server();
		const long = { extendedUpgrades: true };
		await clears(tenClears);
		await updateStarTimes();
		await playWaves(sim, "session-one");
		expect(
			await run(sim, "mvm.mission.complete", complete("session-one", long))
		).toMatchObject({ stars: null, times: [] });
		expect(await read(sim, long)).toMatchObject({
			mission: { best: FAST },
			times: [],
		});
		expect(await read(sim)).toMatchObject({
			mission: { best: 100 },
			times: [400, 600, 800, 1000],
		});
		// With the robots of the mission there are star times before the clears.
		await read(sim, { ...long, load: LOAD });
		expect((await read(sim, long)).times).toEqual(LOAD_TIMES);
		// The run above is the tenth clear.
		await clears(tenClears.slice(1), long);
		expect(await updateStarTimes()).toEqual({ missions: 2, updated: 1 });
		const rows = await NovusStarTimesModel.find({}).sort({ _id: 1 }).lean();
		expect(rows).toMatchObject([
			{ clears: 10, times: [400, 600, 800, 1000] },
			{ clears: 10, extendedUpgrades: true, times: [500, 700, 900, 1200] },
		]);
		// Every run is rated again with the star times of its own group.
		const own = await read(sim, long);
		expect(own.clears).toBe(10);
		expect(await rateAgain()).toMatchObject({ runs: 21 });
		expect(
			await NovusMissionCompletionModel.distinct("starTimes", long)
		).toEqual([...new Set(own.times)].sort((a, b) => a - b));
		expect(
			await NovusMissionCompletionModel.countDocuments({
				extendedUpgrades: { $ne: true },
				starTimes: [400, 600, 800, 1000],
			})
		).toBe(10);
	});

	test("a mission is rated with its stored star times", async () => {
		const sim = await server();
		await NovusStarTimesModel.create({
			...FIELD,
			clears: 50,
			day: "2026-01-01",
			times: [600, 900, 1300, 1500],
		});
		await playWaves(sim, "session-one");
		expect(
			await run(sim, "mvm.mission.complete", complete("session-one"))
		).toMatchObject({ stars: 3, times: [600, 900, 1300, 1500] });
	});

	test("the robots of the mission give star times for it and its waves", async () => {
		const sim = await server();
		const answer = await read(sim, { load: LOAD });
		expect(answer).toMatchObject({
			clears: 0,
			estimated: true,
			times: LOAD_TIMES,
		});
		expect(answer.waves).toEqual(
			Array.from({ length: WAVES }, () => [135, 170, 220, 300])
		);
		// Kept for the next one who asks, and for a run's rating.
		expect((await read(sim)).times).toEqual(LOAD_TIMES);
		await playWaves(sim, "session-one");
		expect(
			await run(sim, "mvm.mission.complete", complete("session-one"))
		).toMatchObject({ stars: 2, times: LOAD_TIMES });
		const [row] = await NovusMissionCompletionModel.find({}).lean();
		expect(row?.starTimes).toEqual(LOAD_TIMES);
	});

	test("only a wave nobody can read goes without star times", async () => {
		const sim = await server();
		const nothing = Object.fromEntries(
			Object.keys(LOAD.waves[0] ?? {}).map((key) => [key, 0])
		);
		const load = { ...LOAD, waves: LOAD.waves.with(1, nothing as never) };
		const answer = await read(sim, { load });
		expect(answer.times).toEqual(LOAD_TIMES); // it counts as the average
		expect(answer.waves).toEqual(
			LOAD.waves.map((_, i) => (i === 1 ? [] : [135, 170, 220, 300]))
		);
		await NovusWaveModel.insertMany(
			LOAD.waves.map((_, i) => ({
				...FIELD,
				playedAt: new Date(),
				steamId: B,
				success: true,
				time: 135,
				unranked: "",
				wave: i + 1,
			}))
		);
		expect((await rateAgain()).waves).toBe(WAVES - 1);
		expect(await NovusWaveModel.findOne({ wave: 2 }).lean()).not.toHaveProperty(
			"stars"
		);
	});

	test("a run with a modifier is rated with that modifier, and changes nothing for others", async () => {
		const sim = await server();
		const glass = await read(sim, { load: LOAD, mods: ["glass"] });
		expect(glass.times[0]).toBeLessThan(LOAD_TIMES[0]);
		expect((await read(sim)).times).toEqual(LOAD_TIMES);
		const mods = { load: LOAD, mods: ["glass"], unranked: "settings" };
		expect(
			await run(
				sim,
				"mvm.mission.complete",
				complete("session-one", { ...mods, durationSec: glass.times[0] })
			)
		).toMatchObject({ bonus: [], stars: 5, times: glass.times });
		const [row] = await NovusMissionCompletionModel.find({}).lean();
		expect(row?.mods).toEqual(["glass"]);
	});

	test("a won wave gets stars and counts for the best times, a lost one neither", async () => {
		const sim = await server();
		await read(sim, { load: LOAD });
		const wave = (extra: Record<string, unknown>) =>
			run(sim, "mvm.wave", {
				...RUN,
				durationSec: 150,
				players: [A, B].map((steamId) => ({ class: 1, steamId })),
				sessionKey: "session-one",
				success: true,
				wave: 2,
				...extra,
			});
		const times = [135, 170, 220, 300];
		expect(await wave({ durationSec: 60, success: false })).toMatchObject({
			stars: null,
			times,
		});
		expect(await wave({})).toMatchObject({ stars: 4, times });
		expect(await wave({ durationSec: 135 })).toMatchObject({ stars: 5 });
		const asked = { players: [A, "76561198000007777"] };
		const waves = await read(sim, asked);
		expect(waves).toMatchObject({
			best: [0, 135],
			holders: ["", "Name 21 +1"],
			mission: { best: 0, holder: "" },
			players: [{ best: [0, 135], mission: 0, steamId: A }],
		});
		await run(sim, "mvm.mission.complete", complete("session-one"));
		expect(await read(sim, asked)).toMatchObject({
			mission: { best: FAST, holder: "Name 21 +1" },
			players: [{ best: [0, 135], mission: FAST, steamId: A }],
		});
	});
});

describe("the star times of any mission, for the in-game records", () => {
	const PATH = `/mvm/star-times?mission=${FIELD.popfile}`;

	test("are those of the mission and its waves, per team size", async () => {
		const sim = await server();
		const wave: MissionStarTimes = [135, 170, 220, 300];
		await sim.request("POST", "/mvm/star-times", { ...FIELD, load: LOAD });
		clearCache();
		const res = await sim.request("GET", PATH);
		expect(res.status).toBe(200);
		const { teams, ...rest } = (await res.json()) as MissionStars;
		expect(rest).toEqual({
			extended: false,
			groups: [{ extended: false, x1000: false }],
			map: FIELD.map,
			mission: FIELD.popfile,
			x1000: false,
		});
		expect(teams.find((team) => team.teamSize === FIELD.teamSize)).toEqual({
			clears: 0,
			estimated: true,
			teamSize: FIELD.teamSize,
			times: LOAD_TIMES,
			waves: Array.from({ length: WAVES }, () => wave),
		});
		// The same robots give every other team size its times.
		const everySize = Array.from({ length: 10 }, (_, i) => i + 1);
		expect(teams.map((team) => team.teamSize)).toEqual(everySize);
		const other = await sim.request("GET", `${PATH}&extended=1`);
		const long = (await other.json()) as MissionStars;
		expect(long.extended).toBe(true);
		expect(long.teams.map((team) => team.teamSize)).toEqual(everySize);
	});

	test("a mission nobody knows is a 404", async () => {
		const sim = await server();
		clearCache();
		expect((await sim.request("GET", PATH)).status).toBe(404);
	});
});

test("best times in milliseconds next to ones in whole seconds", async () => {
	const sim = await server();
	const wave = (number: number, extra: Record<string, unknown>) =>
		run(sim, "mvm.wave", {
			...RUN,
			players: [A, B].map((steamId) => ({ class: 1, steamId })),
			sessionKey: "session-one",
			success: true,
			wave: number,
			...extra,
		});
	await wave(1, { durationSec: 100 });
	await wave(2, { durationMs: 99_600, durationSec: 100 });
	await wave(2, { durationSec: 120 });
	await run(
		sim,
		"mvm.mission.complete",
		complete("session-one", { fightMs: 199_600, fightSec: 200 })
	);
	const res = await sim.request("POST", "/mvm/star-times", {
		...FIELD,
		players: [A],
	});
	expect(await res.json()).toMatchObject({
		best: [100, 100],
		bestMs: [0, 99_600],
		mission: { best: 200, bestMs: 199_600 },
		players: [
			{
				best: [100, 100],
				bestMs: [0, 99_600],
				mission: 200,
				missionMs: 199_600,
				steamId: A,
			},
		],
	});
});

describe("runs from before their mission had star times", () => {
	/** One finished run, and the profile that got `bonusXp` for it. */
	async function oldRun(extra: Record<string, unknown> = {}) {
		const sim = await server();
		await NovusMissionCompletionModel.create({
			...FIELD,
			bonusXp: 500,
			completedAt: new Date("2026-12-01T12:00:00Z"),
			creditGrade: "A+",
			sessionId: "d".repeat(24),
			steamId: A,
			time: 540,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
			...extra,
		});
		await NovusStarTimesModel.create({ ...FIELD, load: LOAD });
		return { before: await xpOf(A), sim };
	}
	const row = () => NovusMissionCompletionModel.findOne({ steamId: A }).lean();

	test("get their stars, and the missing XP once", async () => {
		const { before } = await oldRun();
		expect(await rateAgain()).toEqual({ runs: 1, waves: 0 });
		// 2000 XP is a mission's normal XP: +50% for the 5 stars.
		expect((await xpOf(A)) - before).toBe(1000);
		expect(await row()).toMatchObject({
			bonusXp: 1500,
			stars: 5,
			starTimes: LOAD_TIMES,
		});
		expect(await rateAgain()).toEqual({ runs: 0, waves: 0 });
		expect((await xpOf(A)) - before).toBe(1000);
	});

	test("never lose a star", async () => {
		const { before } = await oldRun({ stars: 4, time: 5000 });
		await rateAgain();
		expect(await row()).toMatchObject({ bonusXp: 500, stars: 4 });
		expect(await xpOf(A)).toBe(before);
	});

	test("with a modifier are rated with that modifier", async () => {
		await oldRun({ mods: ["glass"], time: 500, unranked: "settings" });
		await rateAgain();
		expect(await row()).toMatchObject({
			bonusXp: 500,
			stars: 4,
			starTimes: [400, 500, 640, 880],
		});
	});

	test("get no XP when they never could: unranked, few waves, a dev server", async () => {
		const { before } = await oldRun({ bonusXp: 0, unranked: "settings" });
		await NovusMissionCompletionModel.insertMany(
			[
				{ bonusXp: 0, sessionId: "e".repeat(24), wavesPlayed: 1 },
				{ bonusXp: undefined, sessionId: "f".repeat(24) },
			].map((extra) => ({
				...FIELD,
				completedAt: new Date("2026-12-01T12:00:00Z"),
				creditGrade: "A+",
				steamId: A,
				time: 540,
				unranked: "",
				waves: WAVES,
				wavesPlayed: WAVES,
				...extra,
			}))
		);
		expect((await rateAgain()).runs).toBe(3);
		expect(await NovusMissionCompletionModel.countDocuments({ stars: 5 })).toBe(
			3
		);
		expect(await xpOf(A)).toBe(before);
	});

	test("their won waves get stars too", async () => {
		await oldRun();
		await NovusWaveModel.insertMany(
			[135, 170, 200, 300, 301].map((time, i) => ({
				...FIELD,
				playedAt: new Date(),
				steamId: B,
				success: i < 4 || undefined,
				time,
				unranked: "",
				wave: (i % WAVES) + 1,
			}))
		);
		expect((await rateAgain()).waves).toBe(4);
		const waves = await NovusWaveModel.find({}).sort({ time: 1 }).lean();
		expect(waves.map((w) => w.stars)).toEqual([5, 4, 3, 2, undefined]);
	});
});
