// MvM results that arrive late or out of order: the game server was offline, or
// the API did not answer, and titan-api sends its queue again.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import { NovusMissionCompletionModel, NovusWaveModel } from "@hype/db";

import type { App } from "../../../app";
import {
	A,
	B,
	complete,
	FIELD,
	mvmServer,
	playWaves,
	RUN,
	run,
	WAVES,
} from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";

const HOUR_MS = 3_600_000;
const RIVAL = "76561198000005001";

let app: App;

setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusStarReward",
		"NovusStarTimes",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

/** Wave 1 won by another team on another server. */
const rivalWave = (time: number, playedAt: number, letter: string) =>
	NovusWaveModel.create({
		...FIELD,
		playedAt: new Date(playedAt),
		sessionId: letter.repeat(24),
		steamId: RIVAL,
		success: true,
		time,
		unranked: "",
		wave: 1,
	});

const recordsOfWave1 = async () =>
	(await NovusWaveModel.find({ steamId: { $in: [A, B] }, wave: 1 }).lean()).map(
		(row) => row.record
	);

describe("a wave that arrives after a faster one that was played later", () => {
	test("keeps the record it was when it was won", async () => {
		const sim = await mvmServer(app);
		await rivalWave(120, Date.now() - HOUR_MS, "a");
		await rivalWave(90, Date.now() + HOUR_MS, "b");
		await playWaves(sim, "session-late");
		expect(await recordsOfWave1()).toEqual(["wr", "wr"]);
		await run(sim, "mvm.mission.complete", complete("session-late"));
		const row = await NovusMissionCompletionModel.findOne({
			steamId: A,
		}).lean();
		expect(row?.rewards).toContainEqual(
			expect.objectContaining({ kind: "waves", waveWrs: 1 })
		);
	});

	test("is no record when the faster one was played before it", async () => {
		const sim = await mvmServer(app);
		await rivalWave(90, Date.now() - HOUR_MS, "a");
		await playWaves(sim, "session-late");
		expect(await recordsOfWave1()).toEqual([undefined, undefined]);
	});
});

describe("the end of a mission whose waves are still queued", () => {
	test("waits for them, so the run is paid for all its waves", async () => {
		const sim = await mvmServer(app);
		for (let wave = 1; wave <= WAVES; wave += 1) {
			sim.emit("mvm.wave", null, {
				...RUN,
				durationSec: 100,
				players: [A, B].map((steamId) => ({ class: 1, steamId })),
				sessionKey: "session-queued",
				success: true,
				wave,
			});
		}
		const end = sim.emit(
			"mvm.mission.complete",
			null,
			complete("session-queued")
		);
		const early = await sim.flush({ only: (row) => row === end });
		expect(early.results.get(sim.eventId(end.seq))).toMatchObject({
			code: "GAP",
			status: "retry",
		});
		expect(await NovusMissionCompletionModel.countDocuments({})).toBe(0);
		await sim.drain();
		expect(sim.outbox).toHaveLength(0);
		const rows = await NovusMissionCompletionModel.find({}).lean();
		expect(rows.map((row) => row.wavesPlayed)).toEqual([WAVES, WAVES]);
		expect(rows.every((row) => (row.rewards ?? []).length > 0)).toBe(true);
	});
});
