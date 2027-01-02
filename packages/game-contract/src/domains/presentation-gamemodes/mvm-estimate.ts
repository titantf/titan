// MvM star times from the mission itself (#1483): the game server sums up the
// robots of each wave of the loaded mission file and sends that (`MvmLoad`);
// the functions here turn it into star times per wave, and the mission's star
// times are those of its waves added up: a mission's time is its won waves,
// without lost tries and breaks. Real clears take over step by step: with n of
// MVM_RATING.clearsNeeded clears they count for n parts. Every number that can
// be tuned is in MVM_ESTIMATE, so a change needs no plugin release.
import { z } from "zod";

import {
	MVM_RATING,
	MVM_SHORT_MISSION,
	type MvmStarTimes,
	perStar,
} from "./mvm-rating";

/**
 * The most waves a mission can have (#1981). The longest one on the servers has
 * 181. A refused wave is lost for everyone, so there is room to spare.
 */
export const MVM_MAX_WAVES = 300;

export const MVM_ESTIMATE = {
	/** The share of a mission's waves that must be known for star times (#1981). */
	knownWaves: 0.5,
	/** What a run modifier does to the damage of the team. */
	modDamage: {
		bloodlust: 1,
		chaos: 0.9,
		fast: 1.3,
		glass: 1.5,
		gravity: 0.95,
		hardcore: 0.8,
		norespawns: 0.8,
	},
	/**
	 * Damage per second a player deals over a whole wave. Fitted on 117 won waves
	 * of the live servers (December 2026).
	 */
	playerDamage: 400,
	/** The same with TF2x1000 weapons. */
	playerDamageX1000: 4000,
	/** Wave times are rounded up to this many seconds. */
	roundSec: 5,
	/** The slowest time for 5, 4, 3 and 2 stars, as a multiple of the expected one. */
	starFactors: [1.1, 1.4, 1.8, 2.5],
	/** Seconds the robots need from their spawn to the defenders. */
	walkSec: 20,
} as const;

const whole = (min: number, max: number) =>
	z
		.number()
		.transform((n) =>
			Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : min
		);

const HEALTH_MAX = 2_000_000_000;

/**
 * What one wave of the loaded mission file has; support robots never count.
 * All zeros: the file does not say how long this wave takes (#1981).
 */
export const MvmWaveLoad = z.object({
	/** Health of the giants and bosses, as in the mission file. */
	giantHealth: whole(0, HEALTH_MAX),
	giants: whole(0, 10_000),
	/** Health of the other robots, as in the mission file. */
	health: whole(0, HEALTH_MAX),
	robots: whole(0, 10_000),
	/** Seconds until the last robot is out when each one dies at once. */
	spawnSec: whole(0, 10_800),
	tankHealth: whole(0, HEALTH_MAX),
	tanks: whole(0, 1000),
});
export type MvmWaveLoad = z.infer<typeof MvmWaveLoad>;

/** The loaded mission and the server's scaling for the team it was asked for. */
export const MvmLoad = z.object({
	/** Robot and tank health in percent of the mission file: team size, difficulty, x1000. */
	healthPercent: whole(1, 1_000_000),
	/** Percent of the plain robots that stay for a small team. */
	keepPercent: whole(1, 100),
	/** Tank health in percent, on top of `healthPercent`. */
	tankPercent: whole(1, 100_000),
	waves: z.array(MvmWaveLoad).min(1).max(MVM_MAX_WAVES),
});
export type MvmLoad = z.infer<typeof MvmLoad>;

/** Run modifiers by name ("glass", "fast"); unknown ones change nothing. */
export const MvmMods = z.array(z.string().max(32)).max(16);

export interface MvmStarPlan {
	/** Real clears alone do not say it yet. */
	estimated: boolean;
	/** Star times of the whole mission. */
	times: MvmStarTimes;
	/**
	 * Star times per wave, null for one the mission file says nothing of; empty
	 * when nothing is known of the waves.
	 */
	waves: (MvmStarTimes | null)[];
}

interface TeamSetup {
	mods?: readonly string[];
	teamSize: number;
	x1000: boolean;
}

/** False for a wave whose length nobody knows: it has nothing to shoot. */
export const isKnownWave = (wave: MvmWaveLoad): boolean =>
	wave.robots + wave.giants + wave.tanks > 0;

/** Health the team has to shoot down in a wave. */
export function waveHealth(load: MvmLoad, wave: MvmWaveLoad): number {
	const robots =
		(wave.health * load.keepPercent) / 100 +
		wave.giantHealth +
		(wave.tankHealth * load.tankPercent) / 100;
	return (robots * load.healthPercent) / 100;
}

const MOD_DAMAGE = new Map<string, number>(
	Object.entries(MVM_ESTIMATE.modDamage)
);

/** Damage per second of the whole team. */
export function teamDamage({ mods = [], teamSize, x1000 }: TeamSetup): number {
	const base = x1000
		? MVM_ESTIMATE.playerDamageX1000
		: MVM_ESTIMATE.playerDamage;
	return mods.reduce(
		(damage, mod) => damage * (MOD_DAMAGE.get(mod) ?? 1),
		base * Math.max(1, teamSize)
	);
}

const sum = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0);

/**
 * The seconds a good team is expected to need for each wave. A wave nothing is
 * known of counts as the average of the others.
 */
export function expectedWaveTimes(load: MvmLoad, team: TeamSetup): number[] {
	const damage = teamDamage(team);
	const known = load.waves.map((wave) =>
		isKnownWave(wave)
			? MVM_ESTIMATE.walkSec +
				Math.max(wave.spawnSec, waveHealth(load, wave) / damage)
			: null
	);
	const times = known.filter((time) => time !== null);
	const average = sum(times) / Math.max(1, times.length);
	return known.map((time) => time ?? average);
}

/** Whether the file says enough: one with too few known waves can't be read. */
export function isReadableLoad(load: MvmLoad): boolean {
	const known = load.waves.filter(isKnownWave).length;
	return known > 0 && known >= load.waves.length * MVM_ESTIMATE.knownWaves;
}

/** Star times of a mission that do not come from its robots (mvm-objective-times.ts). */
export interface MvmListedTimes {
	times: MvmStarTimes;
	/** How many waves the mission has, null while nobody knows. */
	waves: number | null;
}

const roundUp = (seconds: number) =>
	Math.ceil(seconds / MVM_ESTIMATE.roundSec) * MVM_ESTIMATE.roundSec;

/**
 * The star times of a mission that can't be read: the listed ones until the
 * clears took over, and the clears alone for a mission that has none listed.
 */
function planWithoutLoad(
	cleared: MvmStarTimes | null,
	real: number,
	listed: MvmListedTimes | null
): MvmStarPlan | null {
	const start = real < 1 ? listed?.times : cleared;
	if (!start) {
		return null;
	}
	const times =
		real < 1 && cleared
			? perStar((i) => roundUp(start[i] * (1 - real) + cleared[i] * real))
			: start;
	return {
		estimated: real < 1,
		times,
		// A mission of one wave takes as long as its wave.
		waves: listed?.waves === 1 ? [times] : [],
	};
}

/**
 * The star times of a mission and its waves, or null while nothing says how
 * long it takes. `clears` runs gave the times `cleared` (`clearedStarTimes`).
 * No wave time is below the time its robots need to spawn. `listed` counts when
 * the mission can't be read.
 */
export function mvmStarPlan(input: {
	cleared: MvmStarTimes | null;
	clears: number;
	listed?: MvmListedTimes | null;
	load: MvmLoad | null;
	team: TeamSetup;
}): MvmStarPlan | null {
	const { cleared, clears, listed = null, load, team } = input;
	const real = cleared ? Math.min(1, clears / MVM_RATING.clearsNeeded) : 0;
	if (!(load && isReadableLoad(load))) {
		return planWithoutLoad(cleared, real, listed);
	}
	const expected = expectedWaveTimes(load, team);
	const total = sum(expected);
	const factors = perStar((i) => {
		const clear = (cleared?.[i] ?? 0) / total;
		return MVM_ESTIMATE.starFactors[i] * (1 - real) + clear * real;
	});
	const waves = load.waves.map((wave, n) =>
		perStar((i) => {
			const seconds = Math.max(wave.spawnSec, (expected[n] ?? 0) * factors[i]);
			return roundUp(seconds);
		})
	);
	return {
		estimated: real < 1,
		times: perStar((i) => sum(waves.map((wave) => wave[i]))),
		waves: waves.map((times, n) => {
			const wave = load.waves[n];
			return wave && isKnownWave(wave) ? times : null;
		}),
	};
}

/**
 * Whether a mission is too short for rewards (#1993), by what the servers sent
 * of its file for each team size. Only its robots count: fast or slow clears
 * never change it. For every team it must be short, and a mission that can't be
 * read is not.
 */
export const isShortMission = (
	loads: readonly (Omit<TeamSetup, "mods"> & { load: MvmLoad })[]
): boolean =>
	loads.length > 0 &&
	loads.every(({ load, teamSize, x1000 }) => {
		const plan = mvmStarPlan({
			cleared: null,
			clears: 0,
			load,
			team: { teamSize, x1000 },
		});
		return plan !== null && plan.times[0] < MVM_SHORT_MISSION.belowSec;
	});
