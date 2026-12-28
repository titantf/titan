// The rolls that come with a mission bonus, for a run that is rated later.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { NovusMissionCompletionModel, NovusStarTimesModel } from "@hype/db";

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
});
