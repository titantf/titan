// What the MvM rating tests share (#1483): a test mission, its runs, its waves
// and its star times.
import {
	NovusMissionCompletionModel,
	NovusStarTimesModel,
	ProfileModel,
} from "@hype/db";
import type { MvmStarTimes } from "@hype/game-contract";

import type { App } from "../../../app";
import { createSimServer, type SimServer } from "./sim";

export const A = "76561198000004321";
export const B = "76561198000000001";

export interface Rated {
	bonus: { steamId: string; xp: number }[];
	creditGrade: string | null;
	stars: number | null;
	times: number[];
}

export const RUN = {
	map: "mvm_ma_test",
	popfile: "mvm_ma_test_expert",
	unranked: "",
	x1000: false,
};
export const FIELD = {
	map: RUN.map,
	popfile: RUN.popfile,
	teamSize: 2,
	x1000: false,
};
export const WAVES = 4;
/** The star times most tests rate with, and a run fast enough for 5 stars. */
export const TIMES = [1440, 1800, 2160, 2880];
export const FAST = 1200;

/** A server with A and B on it. */
export async function mvmServer(app: App): Promise<SimServer> {
	const sim = await createSimServer(app);
	for (const steamId of [A, B]) {
		sim.connect(steamId, `Name ${steamId.slice(-2)}`);
	}
	await sim.heartbeat();
	await sim.drain();
	return sim;
}

export async function run(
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
export async function playWaves(
	sim: SimServer,
	sessionKey: string,
	ofB = WAVES
) {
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

export const complete = (
	sessionKey: string,
	extra: Record<string, unknown> = {}
) => ({
	...RUN,
	creditsAcquired: 1000,
	creditsDropped: 1000,
	durationSec: FAST,
	players: [A, B],
	sessionKey,
	waves: WAVES,
	...extra,
});

export const xpOf = async (steamId: string) =>
	(await ProfileModel.findOne({ steamId }, { score: 1 }).lean())?.score ?? 0;

/** Ranked clears of other runs: one row each, `seconds` long. */
export async function clears(
	seconds: readonly number[],
	extra: Partial<typeof FIELD> & { extendedUpgrades?: boolean } = {}
) {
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
			...extra,
		}))
	);
}

/** The mission has star times: `TIMES`. */
export const known = () =>
	NovusStarTimesModel.create({
		...FIELD,
		clears: 50,
		day: "2026-01-01",
		times: TIMES,
	});

/** 80,000 health a wave: 100 s for two players, and 20 s to walk. */
export const LOAD = {
	healthPercent: 100,
	keepPercent: 100,
	tankPercent: 100,
	waves: Array.from({ length: WAVES }, () => ({
		giantHealth: 40_000,
		giants: 5,
		health: 40_000,
		robots: 200,
		spawnSec: 60,
		tankHealth: 0,
		tanks: 0,
	})),
};
/** Four waves of 135, 170, 220 and 300 s. */
export const LOAD_TIMES: MvmStarTimes = [540, 680, 880, 1200];

/**
 * One wave with one robot that comes after `spawnSec` seconds. Its 5-star time is
 * 25 s, 175 s with 139 of them and 180 s with 143: the last one is not too
 * short for rewards (#1993).
 */
export const oneRobot = (spawnSec = 0) => ({
	healthPercent: 100,
	keepPercent: 100,
	tankPercent: 100,
	waves: [
		{
			giantHealth: 0,
			giants: 0,
			health: 125,
			robots: 1,
			spawnSec,
			tankHealth: 0,
			tanks: 0,
		},
	],
});

export const tenClears = Array.from({ length: 10 }, (_, i) => (i + 1) * 100);
