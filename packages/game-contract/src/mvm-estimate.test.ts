// The MvM star time estimate (#1483): star times from the robots of a mission,
// and how the recorded clears take over.
import { describe, expect, it } from "bun:test";

import {
	expectedWaveTimes,
	isShortMission,
	MVM_ESTIMATE,
	MVM_MAX_WAVES,
	MVM_SHORT_MISSION,
	MvmLoad,
	type MvmStarTimes,
	type MvmWaveLoad,
	mvmStarPlan,
	normalLoad,
	objectiveStarTimes,
	objectiveTeamFactor,
	typicalStarTimes,
} from "./index";

const wave = (extra: Partial<MvmWaveLoad> = {}): MvmWaveLoad => ({
	giantHealth: 0,
	giants: 0,
	health: 20_000,
	robots: 100,
	spawnSec: 90,
	tankHealth: 0,
	tanks: 0,
	...extra,
});

const load = (
	waves: MvmWaveLoad[],
	extra: Partial<Omit<MvmLoad, "waves">> = {}
): MvmLoad => ({
	healthPercent: 100,
	keepPercent: 100,
	tankPercent: 100,
	waves,
	...extra,
});

const solo = { teamSize: 1, x1000: false };
const full = { teamSize: 10, x1000: false };
const NONE = { cleared: null, clears: 0 };

const estimate = (l: MvmLoad, team: typeof solo & { mods?: string[] }) => {
	const plan = mvmStarPlan({ ...NONE, load: l, team });
	if (!plan) {
		throw new Error("no star times");
	}
	return plan;
};

/** Ghost Town: one wave with every robot of a mission. */
const oneWave = load([
	wave({
		giantHealth: 100_000,
		giants: 30,
		health: 200_000,
		robots: 900,
		spawnSec: 700,
		tankHealth: 60_000,
		tanks: 2,
	}),
]);

describe("star times from the mission", () => {
	it("a mission of one huge wave gets the time its robots need", () => {
		const { times, waves } = estimate(oneWave, solo);
		// 360,000 health at 400 a second, 20 s to walk: 920 s, and 10% on top.
		expect(times).toEqual([1015, 1290, 1660, 2300]);
		expect(waves).toEqual([times]);
	});

	it("a full team is faster, but never faster than the robots spawn", () => {
		const { times } = estimate(oneWave, full);
		expect(times[0]).toBeLessThan(estimate(oneWave, solo).times[0]);
		expect(times[0]).toBeGreaterThanOrEqual(700);
	});

	it("tanks count with their own health scale", () => {
		const tanks = [wave({ tankHealth: 80_000, tanks: 1 })];
		const [stock] = expectedWaveTimes(load(tanks), solo);
		const [tough] = expectedWaveTimes(load(tanks, { tankPercent: 200 }), solo);
		expect(stock).toBe(20 + 100_000 / 400);
		expect(tough).toBe(20 + 180_000 / 400);
	});

	it("scaled health and fewer robots for a small team count", () => {
		const [half] = expectedWaveTimes(
			load([wave({ giantHealth: 40_000, health: 200_000 })], {
				healthPercent: 200,
				keepPercent: 50,
			}),
			solo
		);
		expect(half).toBe(20 + (140_000 * 2) / 400);
	});

	it("x1000 has its own damage", () => {
		const scaled = load(oneWave.waves, { healthPercent: 2000 });
		const [seconds] = expectedWaveTimes(scaled, { teamSize: 1, x1000: true });
		expect(seconds).toBe(20 + (360_000 * 20) / MVM_ESTIMATE.playerDamageX1000);
	});

	it("a modifier changes the damage of the team, an unknown one nothing", () => {
		const [base] = estimate(oneWave, solo).times;
		const withMods = (mods: string[]) =>
			estimate(oneWave, { ...solo, mods }).times[0];
		expect(withMods(["glass"])).toBeLessThan(base);
		expect(withMods(["hardcore"])).toBeGreaterThan(base);
		expect(withMods(["unheard_of", "constructor"])).toBe(base);
	});

	it("the mission is its waves added up, nothing for the breaks", () => {
		const { times, waves } = estimate(
			load([wave(), wave({ health: 100_000 }), wave({ spawnSec: 200 })]),
			solo
		);
		expect(waves).toHaveLength(3);
		for (const i of [0, 1, 2, 3] as const) {
			expect(times[i]).toBe(
				waves.reduce((sum, one) => sum + (one?.[i] ?? 0), 0)
			);
		}
	});

	it.each([64, 65, 100, 101, 181, MVM_MAX_WAVES])(
		"a mission of %i waves has star times for each of them",
		(n) => {
			const long = MvmLoad.parse(load(Array.from({ length: n }, () => wave())));
			const { times, waves } = estimate(long, solo);
			expect(waves).toHaveLength(n);
			expect(times[0]).toBe((waves[0]?.[0] ?? 0) * n);
		}
	);

	it("a wave nobody can read has no star times, the others keep theirs", () => {
		const unknown = wave({ health: 0, robots: 0, spawnSec: 0 });
		const long = wave({ spawnSec: 200 });
		const { times, waves } = estimate(load([wave(), unknown, long]), solo);
		const alone = estimate(load([wave(), long]), solo);
		expect(waves).toEqual([
			alone.waves[0] ?? null,
			null,
			alone.waves[1] ?? null,
		]);
		// It counts as the average of the others, up to the rounding of a wave.
		const missing = times[0] - alone.times[0];
		expect(Math.abs(missing - alone.times[0] / 2)).toBeLessThanOrEqual(
			MVM_ESTIMATE.roundSec
		);
	});

	it("a mission with too few readable waves counts as an unreadable one", () => {
		const unknown = wave({ health: 0, robots: 0, spawnSec: 0 });
		const plan = (waves: MvmWaveLoad[]) =>
			mvmStarPlan({ ...NONE, load: load(waves), team: solo });
		expect(plan([wave(), unknown])).not.toBeNull();
		expect(plan([wave(), unknown, unknown])).toBeNull();
		expect(plan([unknown])).toBeNull();
	});

	it("each star takes longer than the one above it", () => {
		for (const times of estimate(oneWave, solo).waves) {
			if (!times) {
				throw new Error("no star times");
			}
			expect([...times].sort((a, b) => a - b)).toEqual(times);
			expect(new Set(times).size).toBe(4);
		}
	});
});

describe("recorded clears", () => {
	const cleared: MvmStarTimes = [2000, 2200, 2400, 2600];
	const plan = (clears: number, l: MvmLoad | null = oneWave) =>
		mvmStarPlan({ cleared, clears, load: l, team: solo });

	it("take over step by step until there are enough", () => {
		const [alone] = estimate(oneWave, solo).times;
		const some = plan(4)?.times[0] ?? 0;
		const more = plan(8)?.times[0] ?? 0;
		expect(some).toBeGreaterThan(alone);
		expect(more).toBeGreaterThan(some);
		expect(plan(10)?.times).toEqual(cleared);
		expect(plan(50)?.times).toEqual(cleared);
	});

	it("never ask for less than the robots need to spawn", () => {
		const fast = mvmStarPlan({
			cleared: [100, 100, 100, 100],
			clears: 20,
			load: oneWave,
			team: solo,
		});
		expect(fast?.times).toEqual([700, 700, 700, 700]);
	});

	it("without a readable mission only enough of them count", () => {
		expect(plan(10, null)).toEqual({
			estimated: false,
			times: cleared,
			waves: [],
		});
		expect(plan(9, null)).toBeNull();
		expect(mvmStarPlan({ ...NONE, load: null, team: solo })).toBeNull();
	});
});

describe("a mission whose file says nothing of its length", () => {
	const mission = (episode: string) => `mvm_ma_${episode}_3_v4_int_default`;
	const listed: MvmStarTimes = [645, 735, 945, 1530];
	const cleared: MvmStarTimes = [700, 800, 1000, 1600];
	const plan = (clears: number, waves: number | null = 7) =>
		mvmStarPlan({
			cleared: clears > 0 ? cleared : null,
			clears,
			listed: { times: listed, waves },
			load: null,
			team: solo,
		});

	it("starts from the list, and the clears take over step by step", () => {
		expect(plan(0)).toEqual({ estimated: true, times: listed, waves: [] });
		expect(plan(5)?.estimated).toBe(true);
		expect(plan(5)?.times).toEqual([675, 770, 975, 1565]);
		expect(plan(10)).toEqual({ estimated: false, times: cleared, waves: [] });
	});

	it("one wave takes as long as the mission", () => {
		expect(plan(0, 1)?.waves).toEqual([listed]);
	});

	it("the robots come before the list", () => {
		const own = mvmStarPlan({
			...NONE,
			listed: { times: listed, waves: 1 },
			load: oneWave,
			team: solo,
		});
		expect(own?.times).toEqual(estimate(oneWave, solo).times);
	});

	it("an episode has times for each team size, whatever its version", () => {
		expect(objectiveStarTimes(mission("ep2"), 4)).toEqual(listed);
		expect(objectiveStarTimes("mvm_ma_ep2_4_v9_exp_default", 4)).toEqual(
			listed
		);
		const five = (teamSize: number) =>
			objectiveStarTimes(mission("ep2"), teamSize)?.[0] ?? 0;
		expect(five(1)).toBeGreaterThan(five(4));
		expect(five(8)).toBeLessThan(five(4));
		expect(objectiveStarTimes("mvm_ma_test_expert", 4)).toBeNull();
		expect(objectiveTeamFactor("mvm_coaltown", 4)).toBeNull();
	});

	it("an episode takes longer at a harder difficulty", () => {
		const [normal, hard, nightmare] = (
			[undefined, "hard", "nightmare"] as const
		).map(
			(runMode) => objectiveStarTimes(mission("ep2"), 4, runMode)?.[0] ?? 0
		);
		expect(hard).toBeGreaterThan(normal ?? 0);
		expect(nightmare).toBeGreaterThan(hard ?? 0);
	});

	it("the episode on a clock is the same for everybody", () => {
		const times = objectiveStarTimes(mission("ep9"), 4);
		expect(times).not.toBeNull();
		expect(objectiveStarTimes(mission("ep9"), 1)).toEqual(times);
		expect(objectiveStarTimes(mission("ep9"), 10, "nightmare")).toEqual(times);
		expect(objectiveTeamFactor(mission("ep9"), 1)).toBe(1);
	});

	it.each(["ep3", "ep12b2", "ep12b3"])(
		"%s is short, and never too short for rewards",
		(episode) => {
			const times = objectiveStarTimes(mission(episode), 4);
			expect(times?.[0]).toBeLessThan(MVM_SHORT_MISSION.belowSec);
			// The servers send nothing of it: only robots make a mission short.
			expect(isShortMission([])).toBe(false);
		}
	);

	it("any other mission gets the usual length of its difficulty", () => {
		const times = (waves: number, tier = "advanced", teamSize = 4) =>
			typicalStarTimes({ teamSize, tier, waves });
		expect(times(7)).toEqual([1155, 1470, 1890, 2625]);
		expect(times(7, "intermediate")[0]).toBeLessThan(times(7)[0]);
		expect(times(7, "advanced", 8)[0]).toBeLessThan(times(7)[0]);
		expect(times(1)[0]).toBe(790);
		expect(times(7, "constructor")[0]).toBe(1040);
	});

	it("robots read for another team size are scaled as the servers do", () => {
		expect(normalLoad(oneWave.waves, 6)).toEqual(oneWave);
		expect(normalLoad(oneWave.waves, 10)).toMatchObject({
			healthPercent: 140,
			keepPercent: 100,
		});
		expect(normalLoad(oneWave.waves, 1)).toMatchObject({
			healthPercent: 50,
			keepPercent: 50,
		});
	});
});

describe("the load a game server sends", () => {
	it("is clamped, never refused for a strange number", () => {
		const parsed = MvmLoad.parse(
			load([wave({ health: 9e12, robots: -4, spawnSec: 1e9 })], {
				healthPercent: 0,
			})
		);
		expect(parsed.healthPercent).toBe(1);
		expect(parsed.waves[0]).toMatchObject({ robots: 0, spawnSec: 10_800 });
	});

	it("needs a wave", () => {
		expect(MvmLoad.safeParse(load([])).success).toBe(false);
	});
});

describe("a mission that is too short for rewards", () => {
	/** Waves with one robot that comes after `spawnSec` seconds. */
	const robots = (waves: number, spawnSec = 0) =>
		load(
			Array.from({ length: waves }, () =>
				wave({ health: 125, robots: 1, spawnSec })
			)
		);
	const short = (l: MvmLoad) => isShortMission([{ ...solo, load: l }]);
	const fiveStars = (l: MvmLoad) => estimate(l, solo).times[0];

	it("has a 5-star time below the limit", () => {
		expect(fiveStars(robots(1))).toBe(25);
		expect(short(robots(1))).toBe(true);
		// Seven waves of one robot are a joke too.
		expect(short(robots(7))).toBe(true);
		expect(short(oneWave)).toBe(false);
	});

	it("is not one at the limit", () => {
		const [under, at] = [robots(1, 139), robots(1, 143)];
		expect(fiveStars(under)).toBe(MVM_SHORT_MISSION.belowSec - 5);
		expect(short(under)).toBe(true);
		expect(fiveStars(at)).toBe(MVM_SHORT_MISSION.belowSec);
		expect(short(at)).toBe(false);
	});

	it("is short for every team it was sent for", () => {
		const one = { ...solo, load: robots(1) };
		expect(isShortMission([one, { ...full, load: robots(1) }])).toBe(true);
		expect(isShortMission([one, { ...full, load: oneWave }])).toBe(false);
	});

	it("is known by its robots only", () => {
		expect(isShortMission([])).toBe(false);
		expect(short(load([wave({ robots: 0 })]))).toBe(false);
	});
});
