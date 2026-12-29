// The shared numbers of a map (#4612): an event of a player only leaves a row,
// so players of one map never wait for each other, and the fold adds every row
// once. Runs against a MongoDB replica set.
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";
import {
	MapDayModel,
	MapEntryModel,
	MapPlayDeltaModel,
	MapPlayerStatModel,
	mongoose,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { App } from "../../../app";
import {
	ingestKills,
	ingestObjective,
	ingestPlaytime,
	ingestRoundEnd,
} from "../../maps/ingest";
import { dayKey } from "../../maps/keys";
import {
	cancelMapFoldForTests,
	foldMapPlay,
	noteMapPlay,
	sumMapPlay,
} from "../../maps/play-fold";
import {
	A,
	allResultsOf,
	B,
	C,
	resetPlayersChat,
	resultOf,
} from "../players-chat/testing";
import { setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { mapsFoldJob } from "./jobs";

const MAP = "pl_upward";
const NOON = new Date("2026-12-27T12:00:00.000Z");

let app: App;

beforeAll(async () => {
	app = await setupGameTests([
		"MapDay",
		"MapEntry",
		"MapHeatMonth",
		"MapHeatPoint",
		"MapPlayCursor",
		"MapPlayerDay",
		"MapPlayerStat",
		"MapRecord",
	]);
	await MapPlayDeltaModel.createCollection();
}, 120_000);

beforeEach(async () => {
	cancelMapFoldForTests();
	await resetPlayersChat();
});

const minute = (seconds: number, tfClass = 1) => ({
	map: "PL_Upward",
	slices: [{ class: tfClass, seconds, team: 2 }],
});

const dayOf = (at: Date) =>
	MapDayModel.findOne({ day: dayKey(at), mapName: MAP }).lean();

const play = (
	steamId: string,
	seconds: number,
	session: mongoose.ClientSession
) =>
	ingestPlaytime(
		{
			at: NOON,
			map: MAP,
			slices: [{ class: 1, seconds, team: 2 }],
			steamId,
		},
		session
	);

describe("maps.playtime", () => {
	test("every player leaves one row, and the fold adds them all once", async () => {
		const sim = await createSimServer(app);
		for (const steamId of [A, B, C]) {
			sim.connect(steamId);
		}
		// More than 2 sessions need a heartbeat to corroborate presence (§5.4).
		await sim.heartbeat();
		await sim.flush();
		const row = sim.emit("maps.playtime", A, minute(10));
		sim.emit("maps.playtime", B, minute(7));
		sim.emit("maps.playtime", C, minute(5, 5));
		const flush = await sim.flush({ duplicate: true });
		const [first, second] = allResultsOf(sim, flush, row);
		expect(first).toMatchObject({
			result: { clamped: 0, counted: true, credited: 10 },
			status: "applied",
		});
		expect(second?.status).toBe("duplicate");

		// The events wrote no row that players share.
		expect(await MapDayModel.countDocuments()).toBe(0);
		expect(await MapEntryModel.countDocuments()).toBe(0);
		expect(await MapPlayDeltaModel.countDocuments()).toBe(3);
		// A player's own numbers are there at once: the rating rule reads them.
		const own = await MapPlayerStatModel.findOne({
			mapName: MAP,
			steamId: A,
		}).lean();
		expect(own?.seconds).toBe(10);

		expect(await foldMapPlay()).toBe(3);
		expect(await foldMapPlay()).toBe(0);
		const [day, ...more] = await MapDayModel.find({ mapName: MAP }).lean();
		expect(more).toHaveLength(0);
		expect(day).toMatchObject({
			classes: { medic: { seconds: 5 }, scout: { seconds: 17 } },
			trackedSeconds: 22,
		});
		const entry = await MapEntryModel.findOne({ name: MAP }).lean();
		expect(entry?.addedAt).toBeInstanceOf(Date);
		expect(entry?.lastPlayedAt).toBeInstanceOf(Date);
		expect(await MapPlayDeltaModel.countDocuments()).toBe(0);
	});

	test("two players of one map commit side by side", async () => {
		const one = await mongoose.startSession();
		const two = await mongoose.startSession();
		try {
			// Both are open at once: a row they share would stop the second.
			one.startTransaction({ readConcern: { level: "snapshot" } });
			two.startTransaction({ readConcern: { level: "snapshot" } });
			await play(A, 60, one);
			await play(B, 45, two);
			await one.commitTransaction();
			await two.commitTransaction();
		} finally {
			await one.endSession();
			await two.endSession();
		}
		await foldMapPlay();
		expect((await dayOf(NOON))?.trackedSeconds).toBe(105);
	});

	test("an event that is undone leaves nothing", async () => {
		const undone = withTransaction(async (session) => {
			await play(A, 60, session);
			throw new Error("undone");
		});
		await expect(undone).rejects.toThrow("undone");
		expect(await MapPlayDeltaModel.countDocuments()).toBe(0);
		expect(await foldMapPlay()).toBe(0);
		expect(await dayOf(NOON)).toBeNull();
	});

	test("a community server adds nothing", async () => {
		const sim = await createSimServer(app, { trust: "community" });
		sim.connect(A);
		await sim.flush();
		const row = sim.emit("maps.playtime", A, minute(10));
		expect(resultOf(sim, await sim.flush(), row)).toMatchObject({
			result: { counted: false },
		});
		expect(await MapPlayDeltaModel.countDocuments()).toBe(0);
	});
});

describe("the fold", () => {
	test("rounds, kills and captures reach the day as before", async () => {
		const side = (steamId: string, tfClass: number) => ({
			class: tfClass,
			steamId,
			team: 2 as const,
			x: 1,
			y: 1,
		});
		const later = new Date(NOON.getTime() + 60_000);
		await withTransaction(async (session) => {
			await ingestRoundEnd(
				{
					at: NOON,
					humans: 9,
					map: MAP,
					players: [{ bestLife: 2, steamId: A, team: 2 }],
					seconds: 0,
					winner: "red",
				},
				session
			);
			await ingestRoundEnd(
				{
					at: later,
					humans: 4,
					map: MAP,
					players: [],
					seconds: 300,
					winner: "stalemate",
				},
				session
			);
			await ingestKills(
				{
					at: NOON,
					kills: [{ assister: C, killer: side(A, 1), victim: side(B, 5) }],
					map: MAP,
				},
				session
			);
			await ingestObjective(
				{ at: NOON, map: MAP, team: 2, x: 1, y: 1 },
				session
			);
		});
		// A day that has numbers already keeps them.
		await MapDayModel.create({
			day: dayKey(NOON),
			mapName: MAP,
			peakPlayers: 7,
			rounds: 5,
			sessions: 3,
		});
		expect(await foldMapPlay()).toBe(4);
		expect(await dayOf(NOON)).toMatchObject({
			assists: 1,
			captures: 1,
			classes: { medic: { deaths: 1 }, scout: { kills: 1 } },
			deaths: 1,
			kills: 1,
			peakPlayers: 9,
			roundSeconds: 300,
			rounds: 7,
			sessions: 3,
			untimedRounds: 1,
			wins: { blu: 0, red: 1, stalemate: 1 },
		});
		expect(await MapEntryModel.findOne({ name: MAP }).lean()).toMatchObject({
			addedAt: NOON,
			lastPlayedAt: later,
		});
	});

	test("two folds at once add every row once", async () => {
		const notes = Array.from({ length: 20 }, () =>
			noteMapPlay(MAP, NOON, { add: { trackedSeconds: 3 } }, null)
		);
		await Promise.all(notes);
		const folded = await Promise.all([foldMapPlay(), foldMapPlay()]);
		expect(folded[0] + folded[1]).toBe(20);
		expect((await dayOf(NOON))?.trackedSeconds).toBe(60);
	});

	test("the job adds what a restart left behind", async () => {
		await noteMapPlay(MAP, NOON, { add: { captures: 2 } }, null);
		await mapsFoldJob.run({
			alert: () => Promise.resolve(),
			log: () => undefined,
			name: mapsFoldJob.name,
			signal: new AbortController().signal,
			startedAt: new Date(),
			trigger: "manual",
		});
		expect((await dayOf(NOON))?.captures).toBe(2);
		expect(await MapPlayDeltaModel.countDocuments()).toBe(0);
	});
});

describe("sumMapPlay", () => {
	test("one sum per map and day, one per map", () => {
		const nextDay = new Date("2026-12-28T00:00:10.000Z");
		const row = (at: Date, mapName: string, delta: number, humans = 0) => ({
			add: [{ delta, key: "classes.scout.seconds" }],
			at,
			mapName,
			peakPlayers: humans,
		});
		const { days, maps } = sumMapPlay([
			row(NOON, MAP, 60, 12),
			row(nextDay, MAP, 30),
			row(NOON, MAP, 15, 8),
			row(NOON, "cp_dustbowl", 5),
		]);
		expect(days).toEqual([
			{
				add: { "classes.scout.seconds": 75 },
				day: "2026-12-27",
				mapName: MAP,
				peakPlayers: 12,
			},
			{
				add: { "classes.scout.seconds": 30 },
				day: "2026-12-28",
				mapName: MAP,
				peakPlayers: 0,
			},
			{
				add: { "classes.scout.seconds": 5 },
				day: "2026-12-27",
				mapName: "cp_dustbowl",
				peakPlayers: 0,
			},
		]);
		expect(maps).toEqual([
			{ firstAt: NOON, lastAt: nextDay, mapName: MAP },
			{ firstAt: NOON, lastAt: NOON, mapName: "cp_dustbowl" },
		]);
	});
});
