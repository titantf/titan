// The rolls that come with a mission bonus, for a run that is rated later.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	GameServerModel,
	NovusMissionCompletionModel,
	NovusStarTimesModel,
	ProfileModel,
} from "@hype/db";

import type { App } from "../../../app";
import { A, FIELD, LOAD, mvmServer, WAVES, xpOf } from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { rateAgain } from "./mvm-rate-again";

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

describe("a bonus that is paid later", () => {
	test("rolls for its drops only when it is the first of the run", async () => {
		const rolls: { at?: Date; players: readonly string[] }[] = [];
		const drop: Parameters<typeof rateAgain>[0] = (_ctx, players, at) => {
			rolls.push({ at, players });
			return Promise.resolve({ art: [], blueprints: [] });
		};
		await mvmServer(app); // makes the profile of A
		const run = {
			...FIELD,
			steamId: A,
			time: 540,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
		};
		await NovusMissionCompletionModel.create([
			{
				...run,
				bonusXp: 0,
				completedAt: new Date("2026-12-01T12:00:00Z"),
				creditGrade: "D",
				sessionId: "d".repeat(24),
			},
			{
				...run,
				bonusXp: 500,
				completedAt: new Date("2026-12-02T12:00:00Z"),
				creditGrade: "A+",
				sessionId: "e".repeat(24),
			},
		]);
		await NovusStarTimesModel.create({ ...FIELD, load: LOAD });
		const before = await xpOf(A);
		expect((await rateAgain(drop)).runs).toBe(2);
		expect((await xpOf(A)) - before).toBe(2000);
		expect(rolls).toEqual([
			{ at: new Date("2026-12-01T12:00:00Z"), players: [A] },
		]);
		expect((await rateAgain(drop)).runs).toBe(0);
		expect(rolls).toHaveLength(1);
	});

	test("is paid once for an episode nobody has a row of star times for", async () => {
		await mvmServer(app);
		await NovusMissionCompletionModel.create({
			...FIELD,
			bonusXp: 500,
			completedAt: new Date("2026-12-01T12:00:00Z"),
			creditGrade: "A+",
			map: "mvm_ma_ep3_3_v5_int",
			popfile: "mvm_ma_ep3_3_v5_int_default",
			sessionId: "d".repeat(24),
			steamId: A,
			time: 70, // under three minutes, and still not too short for rewards
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
		});
		const before = await xpOf(A);
		expect((await rateAgain()).runs).toBe(1);
		expect((await xpOf(A)) - before).toBe(1000);
		expect(
			await NovusMissionCompletionModel.findOne({ steamId: A }).lean()
		).toMatchObject({ bonusXp: 1500, stars: 5 });
		expect((await rateAgain()).runs).toBe(0);
		expect((await xpOf(A)) - before).toBe(1000);
	});

	test("pays the red gems with the first bonus, for a run on our own server", async () => {
		await mvmServer(app);
		const ours = await GameServerModel.findOne({ trust: "official" }).lean();
		const theirs = await GameServerModel.create({
			address: "203.0.113.7:27015",
			alias: "Somebody else's server",
			trust: "community",
		});
		const run = {
			...FIELD,
			bonusXp: 0,
			creditGrade: "D",
			steamId: A,
			time: 540,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
		};
		await NovusMissionCompletionModel.create([
			{
				...run,
				completedAt: new Date("2026-12-01T12:00:00Z"),
				serverId: ours?._id,
				sessionId: "d".repeat(24),
			},
			{
				...run,
				completedAt: new Date("2026-12-02T12:00:00Z"),
				serverId: theirs._id,
				sessionId: "e".repeat(24),
			},
			{
				...run,
				bonusXp: 500,
				completedAt: new Date("2026-12-03T12:00:00Z"),
				creditGrade: "A+",
				serverId: ours?._id,
				sessionId: "f".repeat(24),
			},
		]);
		await NovusStarTimesModel.create({ ...FIELD, load: LOAD });
		const drop: Parameters<typeof rateAgain>[0] = () =>
			Promise.resolve({ art: [], blueprints: [] });
		expect((await rateAgain(drop)).runs).toBe(3);
		const gems = async () =>
			(await ProfileModel.findOne({ steamId: A }).lean())?.redgems;
		expect(await gems()).toBe(3);
		await rateAgain(drop);
		expect(await gems()).toBe(3);
	});
});
