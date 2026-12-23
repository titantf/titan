// MvM wave and mission times (#1443): what counts as the best ranked time, when
// a time is a record, and what a completion row says about each player's run.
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
import { clearGameDb, setupGameTests } from "../testing/setup";
import { createSimServer, type SimServer } from "../testing/sim";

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
		"NovusWave",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

interface Time {
	best: number | null;
	record: boolean;
}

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
): Promise<Time> {
	const row = sim.emit(type, null, payload);
	const res = await sim.flush();
	const r = res.results.get(sim.eventId(row.seq));
	if (r?.status !== "applied") {
		throw new Error(`${type}: ${r?.status} ${r?.code ?? ""}`);
	}
	return r.result as Time;
}

const RUN = {
	map: "mvm_ma_test",
	popfile: "mvm_ma_test_expert",
	unranked: "",
	x1000: false,
};

const wave = (
	sessionKey: string,
	durationSec: number,
	extra: Record<string, unknown> = {},
	players = [A, B]
) => ({
	...RUN,
	durationSec,
	players: players.map((steamId) => ({ class: 1, steamId })),
	sessionKey,
	success: true,
	wave: 1,
	...extra,
});

describe("mvm times", () => {
	test("the first ranked wave is a record, then only a faster one", async () => {
		const sim = await server();
		const send = (seconds: number, extra?: Record<string, unknown>) =>
			run(sim, "mvm.wave", wave("session-one", seconds, extra));
		expect(await send(100)).toMatchObject({ best: null, record: true });
		expect(await send(100)).toMatchObject({ best: 100, record: false });
		expect(await send(90)).toMatchObject({ best: 100, record: true });
		expect(await send(120)).toMatchObject({ best: 90, record: false });
	});

	test("lost, unranked and old plugins' waves are never the best time", async () => {
		const sim = await server();
		const send = (seconds: number, extra?: Record<string, unknown>) =>
			run(sim, "mvm.wave", wave("session-one", seconds, extra));
		expect(await send(10, { success: false })).toMatchObject({ record: false });
		expect(await send(20, { unranked: "cheats" })).toMatchObject({
			record: false,
		});
		expect(await send(30, { unranked: undefined })).toMatchObject({
			record: false,
		});
		expect(await send(100)).toMatchObject({ best: null, record: true });
	});

	test("a time only compares within its mission, team size and x1000", async () => {
		const sim = await server();
		await run(sim, "mvm.wave", wave("session-one", 50));
		for (const payload of [
			wave("session-two", 100, {}, [A]),
			wave("session-two", 100, { x1000: true }),
			wave("session-two", 100, { popfile: "mvm_ma_test_normal" }),
			wave("session-two", 100, { wave: 2 }),
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one event after the other.
			expect(await run(sim, "mvm.wave", payload)).toMatchObject({
				best: null,
				record: true,
			});
		}
	});

	test("a completion keeps the run's facts and each player's share of it", async () => {
		const sim = await server();
		await run(sim, "mvm.wave", wave("session-one", 60, {}, [A]));
		await run(sim, "mvm.wave", wave("session-one", 70, { wave: 2 }));
		const complete = (sessionKey: string, durationSec: number) => ({
			...RUN,
			durationSec,
			fightSec: 130,
			players: [A, B],
			sessionKey,
			waves: 2,
		});
		expect(
			await run(sim, "mvm.mission.complete", complete("session-one", 200))
		).toMatchObject({ best: null, record: true });
		const rows = await NovusMissionCompletionModel.find({}).lean();
		expect(rows).toHaveLength(2);
		const of = (steamId: string) => rows.find((r) => r.steamId === steamId);
		expect(of(A)).toMatchObject({
			fightTime: 130,
			map: "mvm_ma_test",
			popfile: "mvm_ma_test_expert",
			teamSize: 2,
			time: 200,
			unranked: "",
			waves: 2,
			wavesPlayed: 2,
			x1000: false,
		});
		expect(of(B)).toMatchObject({ wavesPlayed: 1 });
		expect(
			await run(sim, "mvm.mission.complete", complete("session-two", 180))
		).toMatchObject({ best: 200, record: true });
		expect(await NovusWaveModel.countDocuments({ teamSize: 1 })).toBe(1);
	});
});
