// The team a wave counts for (#3213): the largest one of its run so far, as the
// plugin's chat and `!times` say, not only the players who were left.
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
import { A, B, LOAD, mvmServer, RUN, run } from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";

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

/** The star times of each wave of `LOAD` for two players. */
const TIMES_OF_TWO = [135, 170, 220, 300];

/** A wave of 200 s: 3 stars for two players. */
const wave = (
	sim: SimServer,
	players: string[],
	extra: Record<string, unknown> = {}
) =>
	run(sim, "mvm.wave", {
		...RUN,
		durationSec: 200,
		load: LOAD,
		players: players.map((steamId) => ({ class: 1, steamId })),
		sessionKey: "session-one",
		success: true,
		wave: 1,
		...extra,
	});

const teams = async () =>
	(await NovusWaveModel.find({ steamId: A }).sort({ _id: 1 }).lean()).map(
		(row) => row.teamSize
	);

describe("the team of a wave", () => {
	test("stays that of the run after a player left", async () => {
		const sim = await mvmServer(app);
		const rated = { best: null, stars: 3, times: TIMES_OF_TWO };
		expect(await wave(sim, [A, B])).toMatchObject(rated);
		expect(await wave(sim, [A], { wave: 2 })).toMatchObject(rated);
		expect(await teams()).toEqual([2, 2]);
		// The next team of two is told that time, and beats it.
		const next = { durationSec: 150, sessionKey: "session-two", wave: 2 };
		expect(await wave(sim, [A, B], next)).toMatchObject({
			best: 200,
			record: true,
			stars: 4,
		});
	});

	test("grows with the run, and a lost wave does not set it", async () => {
		const sim = await mvmServer(app);
		await wave(sim, [A, B], { success: false });
		const alone = await wave(sim, [A]);
		expect(alone.times).toHaveLength(4);
		expect(alone.times).not.toEqual(TIMES_OF_TWO);
		await wave(sim, [A, B], { wave: 2 });
		expect(await teams()).toEqual([2, 1, 2]);
	});

	test("is not taken from another run", async () => {
		const sim = await mvmServer(app);
		await wave(sim, [A, B]);
		await wave(sim, [A], { sessionKey: "session-two" });
		expect(await teams()).toEqual([2, 1]);
	});

	test("is the one the plugin counted, for the later waves too", async () => {
		const sim = await mvmServer(app);
		expect(await wave(sim, [A], { teamSize: 2 })).toMatchObject({
			stars: 3,
			times: TIMES_OF_TWO,
		});
		await wave(sim, [A], { wave: 2 });
		expect(await teams()).toEqual([2, 2]);
	});

	test("is never less than the players listed, nor more than a server holds", async () => {
		const sim = await mvmServer(app);
		await wave(sim, [A, B], { teamSize: 1 });
		await wave(sim, [A], { sessionKey: "session-two", teamSize: 0 });
		await wave(sim, [A], { sessionKey: "session-three", teamSize: 5000 });
		await wave(sim, [A], { sessionKey: "session-four", teamSize: 2.9 });
		expect(await teams()).toEqual([2, 1, 100, 2]);
	});
});

describe("the team of a mission", () => {
	const complete = (
		sim: SimServer,
		sessionKey: string,
		extra: Record<string, unknown> = {}
	) =>
		run(sim, "mvm.mission.complete", {
			...RUN,
			durationSec: 200,
			players: [A],
			sessionKey,
			waves: 1,
			...extra,
		});
	const missionTeams = async () =>
		(await NovusMissionCompletionModel.find({}).sort({ _id: 1 }).lean()).map(
			(row) => row.teamSize
		);

	test("is that of its waves, or the one the plugin counted", async () => {
		const sim = await mvmServer(app);
		await wave(sim, [A], { teamSize: 2 });
		await complete(sim, "session-one");
		await complete(sim, "session-two", { teamSize: 2 });
		expect(await missionTeams()).toEqual([2, 2]);
	});

	test("is the players listed when nobody counted more", async () => {
		await complete(await mvmServer(app), "session-one");
		expect(await missionTeams()).toEqual([1]);
	});
});
