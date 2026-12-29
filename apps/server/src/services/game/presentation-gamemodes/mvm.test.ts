// Mann vs. Machine: waves and completions land in one session.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	NovusMapModel,
	NovusMissionCompletionModel,
	NovusMissionModel,
	NovusSessionModel,
	NovusWaveModel,
} from "@hype/db";
import type { EventResult } from "@hype/game-contract";

import type { App } from "../../../app";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer } from "../testing/sim";
import { resetDodgeballCaches } from "./dodgeball";
import { popfileSuffix } from "./mvm";
import {
	A,
	B,
	D,
	join,
	ok,
	rejected,
	run,
} from "./presentation-gamemodes.fixtures";

let app: App;

// Cold runs build indexes and replica-set transactions; keep each test well clear of 5 s.
setDefaultTimeout(30_000);

beforeAll(async () => {
	app = await setupGameTests([
		"NovusMap",
		"NovusMission",
		"NovusMissionCompletion",
		"NovusSession",
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	resetDodgeballCaches();
});

/* ----------------------------------- mvm ----------------------------------- */

describe("mvm (Novus ingestion)", () => {
	const SESSION = "0f1e2d3c-4b5a-4987-8a6b-5c4d3e2f1a0b";

	const wave = (n: number, success: boolean, players: string[]) => ({
		durationSec: 180,
		endTick: 2000,
		map: "mvm_bigrock",
		players: players.map((steamId, i) => ({
			class: i + 1,
			damage: 1000 * (i + 1),
			kills: 10,
			steamId,
		})),
		popfile: "mvm_bigrock_advanced1",
		sessionKey: SESSION,
		startTick: 100,
		success,
		wave: n,
	});

	test("popfile suffix", () => {
		expect(popfileSuffix("mvm_bigrock", "mvm_bigrock")).toBe("");
		expect(popfileSuffix("mvm_bigrock", "mvm_bigrock_advanced1")).toBe(
			"advanced1"
		);
		expect(popfileSuffix("mvm_bigrock", "custom")).toBe("custom");
	});

	test("a mission of 181 waves is saved to its last one (#1981)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		for (const n of [64, 65, 100, 101, 181]) {
			// biome-ignore lint/performance/noAwaitInLoops: one wave after the other.
			ok(await run(sim, "mvm.wave", null, wave(n, true, [A, B])));
		}
		expect(await NovusWaveModel.distinct("wave")).toEqual([
			64, 65, 100, 101, 181,
		]);
		ok(
			await run(sim, "mvm.mission.complete", null, {
				durationSec: 50_000, // more than half a day
				map: "mvm_bigrock",
				players: [A, B],
				popfile: "mvm_bigrock_advanced1",
				sessionKey: SESSION,
				waves: 181,
			})
		);
		expect(await NovusMissionCompletionModel.findOne({}).lean()).toMatchObject({
			time: 50_000,
			waves: 181,
			wavesPlayed: 5,
		});
	});

	test("waves and the completion land in one session, mission resolved, exactly once", async () => {
		const map = await NovusMapModel.create({ name: "mvm_bigrock" });
		const mission = await NovusMissionModel.create({
			mapId: map._id,
			popfile: "advanced1",
			title: "Broken Parts",
		});
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const row = sim.emit("mvm.wave", null, wave(1, false, [A, B]));
		await sim.flush({ dropResponse: true });
		const retried = await sim.flush();
		const r1 = retried.results.get(sim.eventId(row.seq));
		expect(r1?.status).toBe("duplicate");
		const w1 = ok<{ missionId: string; rows: number; sessionId: string }>(
			r1 as EventResult
		);
		expect(w1.rows).toBe(2);
		expect(w1.missionId).toBe(String(mission._id));
		ok(await run(sim, "mvm.wave", null, wave(1, true, [A, B])));
		const done = ok<{ rows: number; sessionId: string }>(
			await run(sim, "mvm.mission.complete", null, {
				durationSec: 1500,
				map: "mvm_bigrock",
				players: [A, B, A],
				popfile: "mvm_bigrock_advanced1",
				sessionKey: SESSION,
				waves: 7,
			})
		);
		expect(done.rows).toBe(2);
		expect(done.sessionId).toBe(w1.sessionId);
		expect(await NovusSessionModel.countDocuments({ code: SESSION })).toBe(1);
		expect(await NovusWaveModel.countDocuments({})).toBe(4);
		expect(
			await NovusWaveModel.countDocuments({ success: true, wave: 1 })
		).toBe(2);
		expect(await NovusMissionCompletionModel.countDocuments({})).toBe(2);
		const stored = await NovusWaveModel.findOne({ steamId: B, success: false })
			.lean()
			.exec();
		expect(stored).toMatchObject({
			class: 2,
			damage: 2000,
			kills: 10,
			time: 180,
		});
	});

	test("the server, the healing and every class are kept; an older plugin leaves them out", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		ok(
			await run(sim, "mvm.wave", null, {
				...wave(1, true, []),
				players: [
					{ class: 7, classes: [3, 7], healing: 4200, steamId: A },
					{ class: 1, steamId: B },
				],
			})
		);
		ok(
			await run(sim, "mvm.mission.complete", null, {
				durationSec: 1500,
				map: "mvm_bigrock",
				players: [A, B],
				popfile: "mvm_bigrock_advanced1",
				sessionKey: SESSION,
				waves: 1,
			})
		);
		const rowOf = (steamId: string) =>
			NovusWaveModel.findOne({ steamId }).lean<Record<string, unknown>>();
		const [medic, scout, done] = await Promise.all([
			rowOf(A),
			rowOf(B),
			NovusMissionCompletionModel.find({}).lean(),
		]);
		expect(medic).toMatchObject({ class: 7, classes: [3, 7], healing: 4200 });
		expect(medic?.serverId).toBeDefined();
		expect(scout).toMatchObject({ class: 1, serverId: medic?.serverId });
		expect(scout).not.toHaveProperty("classes");
		expect(scout).not.toHaveProperty("healing");
		const classesOf = new Map(done.map((row) => [row.steamId, row.classes]));
		expect(classesOf.get(A)).toEqual([3, 7]);
		expect(classesOf.get(B)).toEqual([1]);
		expect(done.map((row) => String(row.serverId))).toEqual([
			String(medic?.serverId),
			String(medic?.serverId),
		]);
	});

	test("money picked up after a won wave is added once, to the right player, wave and try (#4723)", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A, B]);
		const played = (n: number, startTick: number, success: boolean) => ({
			...wave(n, success, []),
			players: [A, B].map((steamId) => ({ cash: 100, class: 1, steamId })),
			startTick,
		});
		ok(await run(sim, "mvm.wave", null, played(1, 100, true)));
		ok(await run(sim, "mvm.wave", null, played(2, 200, false)));
		ok(await run(sim, "mvm.wave", null, played(2, 300, true)));
		// The answer is lost, so it is sent again. D has no row of the wave.
		const late = {
			players: [
				{ cash: 30, steamId: A },
				{ cash: 15, steamId: A },
				{ cash: 500, steamId: D },
			],
			sessionKey: SESSION,
			startTick: 300,
			wave: 2,
		};
		const row = sim.emit("mvm.wave.cash", null, late);
		await sim.flush({ dropResponse: true });
		const again = (await sim.flush()).results.get(sim.eventId(row.seq));
		expect(again?.status).toBe("duplicate");
		expect(ok<{ rows: number }>(again as EventResult).rows).toBe(1);
		// A lost try gets nothing, and neither does a game the site does not know.
		for (const other of [{ startTick: 200 }, { sessionKey: "another-game" }]) {
			// biome-ignore lint/performance/noAwaitInLoops: one event after the other.
			const none = await run(sim, "mvm.wave.cash", null, { ...late, ...other });
			expect(ok<{ rows: number }>(none).rows).toBe(0);
		}
		const cashOf = async (steamId: string) =>
			(
				await NovusWaveModel.find({ steamId }).sort({ startTick: 1 }).lean()
			).map(({ cash }) => cash);
		expect(await cashOf(A)).toEqual([100, 100, 145]);
		expect(await cashOf(B)).toEqual([100, 100, 100]);
		expect(await cashOf(D)).toEqual([]);
		expect(await NovusSessionModel.countDocuments({})).toBe(1);
	});

	test("a lost response is retried without duplicate rows; absent players reject the wave", async () => {
		const sim = await createSimServer(app);
		await join(sim, [A]);
		sim.emit("mvm.wave", null, wave(2, true, [A]));
		await sim.flush({ dropResponse: true });
		await sim.flush({ duplicate: true });
		expect(await NovusWaveModel.countDocuments({})).toBe(1);
		rejected(
			await run(sim, "mvm.wave", null, wave(3, true, [A, D])),
			"NOT_PRESENT"
		);
		rejected(
			await run(sim, "mvm.wave", null, { ...wave(3, true, [A]), wave: 0 }),
			"INVALID_PAYLOAD"
		);
	});
});
