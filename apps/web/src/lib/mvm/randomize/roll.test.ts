import { describe, expect, test } from "bun:test";
import { missionSafetyChecks } from "@hype/contracts/mvm/mission-safety";

import { makeDice } from "@/lib/randomize/dice";

import { hasTankPath, spotsOf } from "../map-spots";
import {
	type Mission,
	newMission,
	newMissionEntry,
	newWave,
	newWaveSpawn,
	STOCK_MVM_MAPS,
	type Wave,
	type WaveSpawn,
} from "../mission";
import { checkMission } from "../mission-checks";
import { exportPop } from "../pop-export";
import { importPop } from "../pop-import";
import { LEVELS, plain, send, sendTanks, stock } from "../presets/ready";
import { usesOf } from "../rafmod-need";
import { READY_ROBOTS } from "../robots";
import { MOST_ROBOTS, waveTimeline } from "../wave-timeline";
import { payOf, weightOf } from "./balance";
import {
	kindOf,
	type PartId,
	ROLL_PARTS,
	type RollOptions,
	rollMission,
	rollSquad,
	rollWave,
} from "./roll";
import { THEMES } from "./themes";

const MAPS = [...STOCK_MVM_MAPS, "mvm_my_own_map"];
const ALL = ROLL_PARTS.map(({ id }) => id);
const TEMPLATE = /Template\s+"?(\w+)/g;
const STOCK = new Set(READY_ROBOTS.map(({ template }) => template));
const EVERYTHING: ReadonlySet<PartId> = new Set(ALL);
const only = (...parts: PartId[]): ReadonlySet<PartId> => new Set(parts);

const mapFor = (seed: number): string => makeDice(seed + 0.5e6).pick(MAPS);

/** Other options for every seed, on dice of their own. */
function optionsFor(seed: number): RollOptions {
	const dice = makeDice(seed + 1e6);
	return {
		level: dice.pick(LEVELS),
		theme: dice.pick(THEMES).id,
		waves: dice.int(3, 8),
	};
}

const start = (seed: number): Mission => ({
	...newMission(),
	map: mapFor(seed),
});

const numbersOf = (spawn: WaveSpawn) =>
	[spawn.totalCount, spawn.maxActive, spawn.spawnCount].map(Number);

/** Everything the tool itself can say about it, and that it can be won. */
function problems(mission: Mission): string[] {
	const pop = exportPop(mission);
	const again = importPop(pop, { map: mission.map });
	return [
		...checkMission(mission).map(({ message }) => message),
		...missionSafetyChecks(mission).map((check) => JSON.stringify(check)),
		...usesOf(mission).map(({ name }) => `needs Rafmod: ${name}`),
		...[...pop.matchAll(TEMPLATE)]
			.filter(([, name]) => !STOCK.has(name ?? ""))
			.map(([, name]) => `not a robot of TF2: ${name}`),
		...(again.ok && exportPop(again.mission) === pop
			? []
			: ["does not read back"]),
		...mission.waves.flatMap((wave, i) =>
			waveProblems(wave).map((text) => `wave ${i + 1}: ${text}`)
		),
	];
}

function waveProblems(wave: Wave): string[] {
	const { ends, length, peak, rows } = waveTimeline(wave);
	const names = wave.spawns.map(({ name }) => name).filter(Boolean);
	return [
		...(ends === "won" ? [] : [`ends ${ends}`]),
		...(peak <= MOST_ROBOTS ? [] : [`${peak} robots at once`]),
		...(length <= 600 ? [] : [`takes ${Math.round(length)} seconds`]),
		...rows.filter(({ never }) => never).map(({ index }) => `${index} never`),
		...(new Set(names).size === names.length ? [] : ["a name twice"]),
		...wave.spawns.flatMap((spawn) => {
			const [total = 0, alive = 0, together = 0] = numbersOf(spawn);
			const whole =
				total % together === 0 && alive % together === 0 && total >= alive;
			return whole ? [] : [`${spawn.name}: ${total} ${alive} ${together}`];
		}),
	];
}

const weightOfWave = (wave: Wave) =>
	wave.spawns
		.filter(({ support }) => support === "off")
		.reduce((sum, spawn) => sum + weightOf(spawn, []), 0);

const mean = (list: readonly number[]) =>
	list.reduce((sum, value) => sum + value, 0) / list.length;

/** What the squads are, without the ids. */
const shown = (spawns: readonly WaveSpawn[]) =>
	spawns.map((spawn) => exportPop({ ...newMission(), waves: [waveOf(spawn)] }));
const waveOf = (...spawns: WaveSpawn[]): Wave => ({
	...newWave(),
	id: "wave",
	spawns,
});

/** A mission somebody made, with something of every part. */
function made(map: string): Mission {
	const places = spotsOf(map);
	const squad = (name: string, waits: Partial<WaveSpawn> = {}) =>
		send(
			plain("Soldier"),
			{ alive: 6, credits: 120, every: 8, together: 3, total: 12 },
			{ name, where: [...places.robots], ...waits }
		);
	const waves = [1, 2, 3, 4].map(() => ({
		...newWave(),
		spawns: [
			squad("Mine"),
			squad("Mine too", { waitForAllSpawned: "Mine" }),
			send(
				stock("Giant_Pyro"),
				{ alive: 1, credits: 210, every: 20, together: 1, total: 2 },
				{ name: "My giants", waitForAllDead: "Mine" }
			),
			...(hasTankPath(map)
				? [sendTanks({ health: "15000" }, { credits: 100, first: 20 })]
				: []),
			send(
				plain("Scout"),
				{ alive: 2, credits: 50, every: 10, together: 1, total: 20 },
				{ support: "unlimited" }
			),
		],
	}));
	return {
		...newMission(),
		map,
		missions: [{ ...newMissionEntry(), beginAtWave: "2" }],
		name: "Robots at my door",
		waves,
	};
}

const ofKind = (mission: Mission, kind: PartId) =>
	mission.waves.map((wave) =>
		wave.spawns.filter((spawn) => kindOf(spawn, mission.templates) === kind)
	);

/** Every way to choose some of the parts. */
const CHOICES = Array.from({ length: 2 ** ALL.length - 1 }, (_, i) =>
	ALL.filter((_part, at) => Math.floor((i + 1) / 2 ** at) % 2 === 1)
);

describe("a whole mission", () => {
	// 600 rolls in blocks: one test has 5 seconds, and all of them took 4 to 5.
	test.each([0, 100, 200, 300, 400, 500])(
		"100 rolls from %i pass every check of the tool, and every wave can be won",
		(first) => {
			for (let seed = first; seed < first + 100; seed += 1) {
				const options = optionsFor(seed);
				const old = start(seed);
				const before = structuredClone(old);
				const mission = rollMission(makeDice(seed), old, EVERYTHING, options);
				expect({ found: problems(mission), seed }).toEqual({ found: [], seed });
				expect(mission.waves.length).toBe(options.waves);
				expect(mission.name).toBe(old.name);
				expect(mission.map).toBe(old.map);
				expect(old).toEqual(before);
			}
		}
	);

	test("every difficulty with every theme", () => {
		for (const level of LEVELS) {
			for (const { id: theme } of THEMES) {
				for (const waves of [1, 2, 8]) {
					const seed = 1000 + waves;
					const options = { level, theme, waves };
					const mission = rollMission(
						makeDice(seed),
						start(seed),
						EVERYTHING,
						options
					);
					expect({ ...options, found: problems(mission) }).toEqual({
						...options,
						found: [],
					});
				}
			}
		}
	});

	test("the waves get stronger and pay more, and so do the difficulties", () => {
		const strength = LEVELS.map((level) => {
			const all: number[] = [];
			const early: number[] = [];
			const late: number[] = [];
			for (let seed = 0; seed < 60; seed += 1) {
				const { theme } = optionsFor(seed);
				const options = { level, theme, waves: 6 };
				const { waves } = rollMission(
					makeDice(seed),
					start(seed),
					EVERYTHING,
					options
				);
				const pays = waves.map(({ spawns }) => payOf(spawns));
				expect(pays).toEqual([...pays].sort((a, b) => a - b));
				expect(pays.at(-1)).toBeGreaterThan(pays[0] ?? 0);
				const weights = waves.map(weightOfWave);
				expect(weights.at(-1)).toBeGreaterThan(weights[0] ?? 0);
				early.push(...weights.slice(0, 3));
				late.push(...weights.slice(3));
				all.push(mean(weights));
			}
			expect(mean(late)).toBeGreaterThan(mean(early) * 1.2);
			return mean(all);
		});
		expect(strength).toEqual([...strength].sort((a, b) => a - b));
	});

	test("a tank only where the map has a way for one", () => {
		const tanks = (map: string) =>
			[1, 2, 3, 4, 5, 6].flatMap((seed) =>
				rollMission(makeDice(seed), { ...newMission(), map }, EVERYTHING, {
					level: "advanced",
					theme: "mixed",
					waves: 7,
				}).waves.flatMap(({ spawns }) =>
					spawns.filter(({ spawner }) => spawner?.kind === "tank")
				)
			).length;
		expect(tanks("mvm_mannhattan")).toBe(0);
		expect(tanks("mvm_coaltown")).toBeGreaterThan(3);
	});

	test("robots come from the places of the map, a maker's own too", () => {
		for (const map of STOCK_MVM_MAPS) {
			const mission = rollMission(
				makeDice(5),
				{ ...newMission(), map },
				EVERYTHING,
				optionsFor(3)
			);
			const senders = [
				...mission.missions,
				...mission.waves.flatMap(({ spawns }) => spawns),
			];
			const strange = senders
				.flatMap(({ where }) => where)
				.filter((where) => !spotsOf(map).points.includes(where));
			expect({ map, strange }).toEqual({ map, strange: [] });
		}
		const own = {
			...newMission(),
			map: "mvm_mine",
			waves: [waveOf({ ...newWaveSpawn(), where: ["cellar"] })],
		};
		const mission = rollMission(makeDice(5), own, EVERYTHING, optionsFor(3));
		const used = mission.waves
			.flatMap(({ spawns }) => spawns)
			.filter(({ spawner }) => spawner?.kind !== "tank")
			.flatMap(({ where }) => where);
		expect([...new Set(used)]).toEqual(["cellar"]);
	});

	test("a map only where there is none", () => {
		const old = { ...newMission(), map: "" };
		const mission = rollMission(makeDice(1), old, EVERYTHING, optionsFor(1));
		expect(mission.map).toBe("mvm_decoy");
		expect(problems(mission)).toEqual([]);
	});
});

describe("locks", () => {
	test("every choice of parts leaves the others as they are", () => {
		for (const [i, parts] of CHOICES.entries()) {
			for (let seed = 0; seed < 24; seed += 1) {
				const old = made(mapFor(seed));
				const next = rollMission(
					makeDice(seed + i * 100),
					old,
					new Set(parts),
					optionsFor(seed)
				);
				const about = { parts, seed };
				expect({ ...about, found: problems(next) }).toEqual({
					...about,
					found: [],
				});
				expect(next.name).toBe(old.name);
				expectKept(old, next, parts);
			}
		}
	});

	test("one part never changes how many waves there are", () => {
		for (const { id } of ROLL_PARTS) {
			const next = rollMission(makeDice(4), made("mvm_decoy"), only(id), {
				level: "expert",
				theme: "melee",
				waves: 8,
			});
			expect(next.waves.length).toBe(4);
		}
	});

	test("waves go only when nothing in them is locked", () => {
		const roll = (...parts: PartId[]) =>
			rollMission(makeDice(4), made("mvm_decoy"), new Set(parts), {
				level: "normal",
				theme: "mixed",
				waves: 3,
			}).waves.length;
		expect(roll(...ALL)).toBe(3);
		expect(roll("robots", "support", "money")).toBe(4);
		expect(roll("robots", "giants", "support")).toBe(4);
	});
});

/** What the parts that were not rolled hold, except names nobody has now. */
function expectKept(old: Mission, next: Mission, rolled: readonly PartId[]) {
	const still = (mission: Mission, kind: PartId) =>
		ofKind(mission, kind).map((spawns) =>
			shown(
				spawns.map((spawn) => ({
					...spawn,
					totalCurrency: "",
					waitForAllDead: "",
					waitForAllSpawned: "",
				}))
			)
		);
	for (const kind of ["robots", "giants", "support"] as const) {
		if (!rolled.includes(kind)) {
			const there = still(next, kind);
			expect(there.slice(0, old.waves.length)).toEqual(still(old, kind));
			expect(there.slice(old.waves.length).flat()).toEqual([]);
		}
	}
	if (!rolled.includes("support")) {
		expect(next.missions).toEqual(old.missions);
	}
	if (!rolled.includes("money")) {
		expect(next.startingCurrency).toBe(old.startingCurrency);
		expect(next.respawnWaveTime).toBe(old.respawnWaveTime);
		const main = (mission: Mission) =>
			mission.waves
				.slice(0, old.waves.length)
				.map(({ spawns }) =>
					payOf(spawns.filter(({ support }) => support === "off"))
				);
		expect(main(next)).toEqual(main(old));
	}
}

describe("one wave", () => {
	test("changes only that wave, with every choice of parts", () => {
		for (const [i, parts] of CHOICES.entries()) {
			for (let seed = 0; seed < 24; seed += 1) {
				const old = made(mapFor(seed));
				const at = seed % old.waves.length;
				const id = old.waves[at]?.id ?? "";
				const next = rollWave(
					makeDice(seed + i * 100),
					old,
					id,
					new Set(parts),
					optionsFor(seed)
				);
				const about = { parts, seed };
				expect({ ...about, found: problems(next) }).toEqual({
					...about,
					found: [],
				});
				expect(next.waves.filter((_, n) => n !== at)).toEqual(
					old.waves.filter((_, n) => n !== at)
				);
				expect(next.missions).toEqual(old.missions);
				expect(next.startingCurrency).toBe(old.startingCurrency);
				if (!parts.includes("robots")) {
					expect(ofKind(next, "robots")[at]?.map(({ name }) => name)).toEqual([
						"Mine",
						"Mine too",
					]);
				}
			}
		}
	});
});

describe("one squad", () => {
	test("changes only that squad, with every choice of parts", () => {
		for (const [i, parts] of CHOICES.entries()) {
			for (let seed = 0; seed < 40; seed += 1) {
				const old = made(mapFor(seed));
				const wave = old.waves[seed % 4] as Wave;
				const spawn = wave.spawns[seed % wave.spawns.length] as WaveSpawn;
				const next = rollSquad(
					makeDice(seed + i * 100),
					old,
					{ spawnId: spawn.id, waveId: wave.id },
					new Set(parts),
					optionsFor(seed)
				);
				const about = { parts, seed };
				expect({ ...about, found: next && problems(next) }).toEqual({
					...about,
					found: [],
				});
				const after = next?.waves[seed % 4]?.spawns ?? [];
				expect(after.map(({ id }) => id)).toEqual(
					wave.spawns.map(({ id }) => id)
				);
				const now = after.find(({ id }) => id === spawn.id);
				expect(now?.name === "" ? "" : spawn.name || now?.name).toBe(now?.name);
				if (!parts.includes("money")) {
					expect(now?.totalCurrency).toBe(spawn.totalCurrency);
				}
			}
		}
	});

	test("becomes the one kind that is asked for, and others follow its name", () => {
		const wave = waveOf(
			send(
				plain("Scout"),
				{ alive: 4, credits: 100, every: 5, together: 2, total: 12 },
				{ name: "Scouts" }
			),
			send(
				plain("Pyro"),
				{ alive: 4, credits: 100, every: 5, together: 2, total: 12 },
				{ name: "Pyros", waitForAllSpawned: "Scouts" }
			)
		);
		const old = { ...newMission(), waves: [wave] };
		const spawnId = wave.spawns[0]?.id ?? "";
		const at = { spawnId, waveId: "wave" };
		const roll = (part: PartId) =>
			rollSquad(makeDice(2), old, at, only(part), optionsFor(1))?.waves[0]
				?.spawns ?? [];
		const [giant, follower] = roll("giants");
		expect(giant && kindOf(giant, [])).toBe("giants");
		expect(follower?.waitForAllSpawned).toBe(giant?.name ?? "none");
		const [helper, free] = roll("support");
		expect(helper?.support).toBe("unlimited");
		expect(free?.waitForAllSpawned).toBe("");
	});

	test("the only squad to beat does not become support", () => {
		const old = newMission();
		const [wave] = old.waves;
		const at = { spawnId: wave?.spawns[0]?.id ?? "", waveId: wave?.id ?? "" };
		expect(
			rollSquad(makeDice(2), old, at, only("support"), optionsFor(1))
		).toBeNull();
	});
});
