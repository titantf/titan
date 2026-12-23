// MvM mission ratings (#1483) end to end: the stars and the credit grade on the
// completion rows, the bonus XP (once per run, half of the waves, ranked only,
// the daily limit) and the daily star times.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import {
	NovusMissionCompletionModel,
	NovusStarTimesModel,
	ProfileModel,
} from "@hype/db";
import { MVM_RATING } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";
import { updateStarTimes } from "./mvm-star-times";

const A = "76561198000004321";
const B = "76561198000000001";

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

interface Rated {
	bonus: { steamId: string; xp: number }[];
	creditGrade: string | null;
	stars: number | null;
	times: number[];
}

const RUN = {
	map: "mvm_ma_test",
	popfile: "mvm_ma_test_expert",
	unranked: "",
	x1000: false,
};
const FIELD = {
	map: RUN.map,
	popfile: RUN.popfile,
	teamSize: 2,
	x1000: false,
};
const WAVES = 4;
/** Within the 5 star time of a mission with 4 waves and no recorded clears (1440 s). */
const FAST = 1200;

async function server(): Promise<SimServer> {
	const sim = await createSimServer(app);
	for (const steamId of [A, B]) {
		sim.connect(steamId, `Name ${steamId.slice(-2)}`);
	}
	await sim.heartbeat();
	await sim.drain();
	return sim;
}

async function run(
	sim: SimServer,
	type: string,
	payload: Record<string, unknown>
): Promise<Rated> {
	const row = sim.emit(type, null, payload);
	const res = await sim.flush();
	const r = res.results.get(sim.eventId(row.seq));
	if (r?.status !== "applied") {
		throw new Error(`${type}: ${r?.status} ${r?.code ?? ""}`);
	}
	return r.result as Rated;
}

/** Every wave of a run is won: A is in all of them, B in the last `ofB`. */
async function playWaves(sim: SimServer, sessionKey: string, ofB = WAVES) {
	for (let wave = 1; wave <= WAVES; wave += 1) {
		const players = wave > WAVES - ofB ? [A, B] : [A];
		// biome-ignore lint/performance/noAwaitInLoops: one wave after the other.
		await run(sim, "mvm.wave", {
			...RUN,
			durationSec: 100,
			players: players.map((steamId) => ({ class: 1, steamId })),
			sessionKey,
			success: true,
			wave,
		});
	}
}

const complete = (sessionKey: string, extra: Record<string, unknown> = {}) => ({
	...RUN,
	creditsAcquired: 1000,
	creditsDropped: 1000,
	durationSec: FAST,
	fightSec: 400,
	players: [A, B],
	sessionKey,
	waves: WAVES,
	...extra,
});

const xpOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }, { score: 1 }).lean())?.score ?? 0;

/** Ranked clears of other runs: one row each, `seconds` long. */
async function clears(seconds: readonly number[]) {
	await NovusMissionCompletionModel.insertMany(
		seconds.map((time, i) => ({
			...FIELD,
			completedAt: new Date(),
			sessionId: i.toString(16).padStart(24, "a"),
			steamId: "76561198000009999",
			time,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
		}))
	);
}

const tenClears = Array.from({ length: 10 }, (_, i) => (i + 1) * 100);

describe("mvm mission rating", () => {
	test("a finished mission gets stars, a credit grade and the bonus XP of both", async () => {
		const sim = await server();
		await playWaves(sim, "session-one");
		const before = await xpOf(A);
		const rated = await run(
			sim,
			"mvm.mission.complete",
			complete("session-one")
		);
		// 2000 XP is a mission's normal XP: +50% for 5 stars, +25% for A+.
		expect(rated).toMatchObject({
			creditGrade: "A+",
			stars: 5,
			times: [1440, 1800, 2160, 2880],
		});
		expect(rated.bonus).toHaveLength(2);
		expect(rated.bonus).toContainEqual({ steamId: A, xp: 1500 });
		expect((await xpOf(A)) - before).toBe(1500);
		const rows = await NovusMissionCompletionModel.find({}).lean();
		expect(rows).toHaveLength(2);
		for (const row of rows) {
			expect(row).toMatchObject({
				bonusXp: 1500,
				creditGrade: "A+",
				creditsAcquired: 1000,
				creditsDropped: 1000,
				stars: 5,
			});
		}
	});

	test("a slow run with missed credits still gets one star and no bonus", async () => {
		const sim = await server();
		await playWaves(sim, "session-one");
		expect(
			await run(
				sim,
				"mvm.mission.complete",
				complete("session-one", { creditsAcquired: 700, durationSec: 9000 })
			)
		).toMatchObject({ bonus: [], creditGrade: "C", stars: 1 });
	});

	test("the bonus is paid once: a repeated answer, or a second end of the same run", async () => {
		const sim = await server();
		await playWaves(sim, "session-one");
		const before = await xpOf(A);
		const row = sim.emit("mvm.mission.complete", null, complete("session-one"));
		await sim.flush({ dropResponse: true });
		const again = await sim.flush();
		expect(again.results.get(sim.eventId(row.seq))?.status).toBe("duplicate");
		expect((await xpOf(A)) - before).toBe(1500);
		expect(
			await run(sim, "mvm.mission.complete", complete("session-one"))
		).toMatchObject({ bonus: [] });
		expect((await xpOf(A)) - before).toBe(1500);
	});

	test("only players who were in at least half of the waves get it", async () => {
		const sim = await server();
		await playWaves(sim, "session-one", 1);
		const one = await run(sim, "mvm.mission.complete", complete("session-one"));
		expect(one.bonus.map((b) => b.steamId)).toEqual([A]);
		expect(
			await NovusMissionCompletionModel.findOne({ steamId: B }).lean()
		).toMatchObject({ bonusXp: 0, stars: 5, wavesPlayed: 1 });
		await playWaves(sim, "session-two", 2);
		const two = await run(sim, "mvm.mission.complete", complete("session-two"));
		expect(two.bonus).toHaveLength(2);
	});

	test("an unranked run gets its stars and grade, but no bonus", async () => {
		const sim = await server();
		await playWaves(sim, "session-one");
		await playWaves(sim, "session-two");
		expect(
			await run(
				sim,
				"mvm.mission.complete",
				complete("session-one", { unranked: "settings" })
			)
		).toMatchObject({ bonus: [], creditGrade: "A+", stars: 5 });
		// The time of a run that did not start at wave 1 says nothing.
		expect(
			await run(
				sim,
				"mvm.mission.complete",
				complete("session-two", { unranked: "late" })
			)
		).toMatchObject({ bonus: [], stars: 1 });
	});

	test("a plugin from before the ratings gets no stars, grade or bonus", async () => {
		const sim = await server();
		await playWaves(sim, "session-one");
		expect(
			await run(
				sim,
				"mvm.mission.complete",
				complete("session-one", {
					creditsAcquired: undefined,
					creditsDropped: undefined,
					unranked: undefined,
				})
			)
		).toMatchObject({ bonus: [], creditGrade: null, stars: null });
	});

	test("the daily limit of missions counts for the bonus too", async () => {
		const sim = await server();
		await playWaves(sim, "session-one");
		await NovusMissionCompletionModel.insertMany(
			Array.from({ length: MVM_RATING.paidPerDay }, (_, i) => ({
				...FIELD,
				bonusXp: 200,
				completedAt: new Date(),
				sessionId: i.toString(16).padStart(24, "b"),
				steamId: A,
				time: 5000,
				unranked: "",
				waves: WAVES,
			}))
		);
		const rated = await run(
			sim,
			"mvm.mission.complete",
			complete("session-one")
		);
		expect(rated.bonus.map((b) => b.steamId)).toEqual([B]);
	});
});

describe("mvm star times", () => {
	const read = async (sim: SimServer) => {
		const res = await sim.request(
			"GET",
			`/mvm/star-times?map=${RUN.map}&popfile=${RUN.popfile}&teamSize=2&waves=${WAVES}&x1000=0`
		);
		expect(res.status).toBe(200);
		return (await res.json()) as { clears: number; times: number[] };
	};

	test("too few clears keep the times from the number of waves", async () => {
		const sim = await server();
		await clears(tenClears.slice(1));
		expect(await updateStarTimes()).toEqual({ missions: 0, updated: 0 });
		expect(await read(sim)).toEqual({
			clears: 0,
			times: [1440, 1800, 2160, 2880],
		});
	});

	test("with enough clears they get stricter by one small step a day", async () => {
		const sim = await server();
		await clears(tenClears); // asks for 400, 600, 800, 1000
		const day = (n: number) => new Date(Date.UTC(2027, 0, n, 4, 40));
		expect(await updateStarTimes(day(1))).toEqual({ missions: 1, updated: 1 });
		const first = { clears: 10, times: [1368, 1710, 2052, 2736] };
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
		expect(await updateStarTimes()).toEqual({ missions: 0, updated: 0 });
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
});
