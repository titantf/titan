/**
 * The Climb: game rules, with no drawing or React in here.
 *
 * The tower is a staircase of crates. Every crate sits one floor above the
 * last and half a tile to the left or right. The player presses the side the
 * next crate is on; the wrong side is a fall. A clock drains all the time and
 * every good step tops it up, so the pace climbs with the tower.
 *
 * The daily tower comes from the UTC date, so everyone climbs the same one.
 */

import { hash32, rng } from "./climb-rng";

export type Side = -1 | 1;
export type Pickup = "coin" | "medkit" | null;

export interface Crate {
	floor: number;
	pickup: Pickup;
	/** Horizontal tile position. Each floor moves it by one, left or right. */
	x: number;
}

export interface Course {
	at: (floor: number) => Crate;
	seed: number;
}

export type Death = "fall" | "time";

export interface Run {
	alive: boolean;
	clock: number;
	coins: number;
	death: Death | null;
	/** Side the player faces, for the sprite. */
	facing: Side;
	floor: number;
	medkits: number;
	started: boolean;
	/** Good steps in a row without the clock dipping under a quarter. */
	streak: number;
	/** Pickups taken, by floor, so a crate pays out once. */
	taken: Set<number>;
	x: number;
}

export type MoveResult =
	| { kind: "step"; pickup: Pickup }
	| { kind: "fall"; side: Side }
	| { kind: "ignored" };

/** The first daily tower. Day numbers count from here. */
const LAUNCH_UTC = Date.UTC(2026, 11, 1);
const DAY_MS = 86_400_000;

export const CLOCK_MAX = 1;
const STEP_BONUS = 0.115;
const MEDKIT_BONUS = 0.55;
const SAFE_START = 6;

/** Days since launch, starting at 1. */
export function dailyNumber(now: Date = new Date()): number {
	const today = Date.UTC(
		now.getUTCFullYear(),
		now.getUTCMonth(),
		now.getUTCDate()
	);
	return Math.floor((today - LAUNCH_UTC) / DAY_MS) + 1;
}

/** Stable seed for a daily tower. */
export function dailySeed(day: number): number {
	return hash32(`titan-climb:${day}`);
}

export function randomSeed(): number {
	return Math.floor(Math.random() * 2 ** 32);
}

/**
 * Builds crates lazily as the player climbs. Turns get likelier with height,
 * and long straight runs are cut short so the tower keeps asking questions.
 */
export function makeCourse(seed: number): Course {
	const next = rng(seed);
	const crates: Crate[] = [{ floor: 0, pickup: null, x: 0 }];
	let side: Side = next() < 0.5 ? -1 : 1;
	let run = 0;
	let sinceMedkit = 0;

	const grow = () => {
		const prev = crates.at(-1) as Crate;
		const floor = prev.floor + 1;
		const turnChance = Math.min(0.5, 0.22 + floor * 0.0015) + run * 0.06;
		if (floor > 2 && next() < turnChance) {
			side = side === 1 ? -1 : 1;
			run = 0;
		} else {
			run += 1;
		}
		sinceMedkit += 1;
		let pickup: Pickup = null;
		const roll = next();
		if (floor > SAFE_START) {
			if (sinceMedkit > 28 && roll < 0.12) {
				pickup = "medkit";
				sinceMedkit = 0;
			} else if (roll > 0.86) {
				pickup = "coin";
			}
		}
		crates.push({ floor, pickup, x: prev.x + side });
	};

	return {
		at(floor: number) {
			while (crates.length <= floor) {
				grow();
			}
			return crates[floor] as Crate;
		},
		seed,
	};
}

export function newRun(): Run {
	return {
		alive: true,
		clock: CLOCK_MAX,
		coins: 0,
		death: null,
		facing: 1,
		floor: 0,
		medkits: 0,
		started: false,
		streak: 0,
		taken: new Set(),
		x: 0,
	};
}

/** Clock drain per second. About 2 steps a second at the start, 4 by floor 100. */
export function drainRate(floor: number): number {
	return Math.min(0.7, 0.22 + floor * 0.0028);
}

export function move(run: Run, course: Course, side: Side): MoveResult {
	if (!run.alive) {
		return { kind: "ignored" };
	}
	run.started = true;
	run.facing = side;
	const target = course.at(run.floor + 1);
	if (target.x !== run.x + side) {
		run.alive = false;
		run.death = "fall";
		run.x += side;
		return { kind: "fall", side };
	}
	run.floor = target.floor;
	run.x = target.x;
	run.clock = Math.min(CLOCK_MAX, run.clock + STEP_BONUS);
	run.streak = run.clock > 0.25 ? run.streak + 1 : 0;
	let pickup: Pickup = null;
	const { floor, pickup: found } = target;
	if (found && !run.taken.has(floor)) {
		run.taken.add(floor);
		pickup = found;
		if (pickup === "coin") {
			run.coins += 1;
		} else {
			run.medkits += 1;
			run.clock = Math.min(CLOCK_MAX, run.clock + MEDKIT_BONUS);
		}
	}
	return { kind: "step", pickup };
}

/** Advances the clock. Returns true when this tick ran it out. */
export function tick(run: Run, seconds: number): boolean {
	if (!(run.alive && run.started)) {
		return false;
	}
	run.clock -= drainRate(run.floor) * seconds;
	if (run.clock <= 0) {
		run.clock = 0;
		run.alive = false;
		run.death = "time";
		return true;
	}
	return false;
}

export interface Zone {
	from: number;
	/** The real TF2 map the tower stands in. */
	map: string;
	name: string;
	/** Where on that map the tower's foot is (the map's own space, metres)
	 * and the way the player's side of the tower looks. */
	stand: { facing: number; position: [number, number, number] };
}

/** Every 50 floors the tower climbs into the next real TF2 map. */
export const ZONES: Zone[] = [
	{
		from: 0,
		map: "ctf_2fort",
		name: "2Fort",
		stand: { facing: Math.PI, position: [9.5, 0.2, 2] },
	},
	{
		from: 50,
		map: "koth_harvest_final",
		name: "Harvest",
		stand: { facing: 0, position: [2.4, 0, 16.3] },
	},
	{
		from: 100,
		map: "koth_viaduct",
		name: "Viaduct",
		stand: { facing: 0, position: [-15.2, 2.9, -34.1] },
	},
	{
		from: 150,
		map: "ctf_doublecross",
		name: "Doublecross",
		stand: { facing: 0, position: [-12.6, 0, 3.25] },
	},
];

export function zoneIndex(floor: number): number {
	let index = 0;
	for (let i = 0; i < ZONES.length; i += 1) {
		if (floor >= (ZONES[i] as Zone).from) {
			index = i;
		}
	}
	return index;
}

export function shareText(opts: {
	coins: number;
	day: number | null;
	floor: number;
}): string {
	const head = opts.day ? `Titan Climb, daily #${opts.day}` : "Titan Climb";
	return `${head}\nFloor ${opts.floor}, ${opts.coins} coins\ntitan.tf/arcade`;
}
