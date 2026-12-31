/**
 * The Climb: one game in progress and how it moves each frame, in tiles and
 * floors. Nothing here draws: world.ts turns a `Game` into the 3D scene.
 * React only holds a `Game` and calls `stepGame` and `advance`.
 */

import {
	type Course,
	dailyNumber,
	dailySeed,
	makeCourse,
	move,
	newRun,
	type Pickup,
	type Run,
	randomSeed,
	type Side,
	tick,
	zoneIndex,
} from "@hype/contracts/climb-engine";
import { type ClimbStep, earliestNextStep } from "@hype/contracts/climb-replay";

export type Mode = "daily" | "free";
export type Phase = "ready" | "playing" | "over";
export type Team = "red" | "blu";

/** Seconds for one hop between crates. */
export const HOP = 0.14;

/** A place on the tower: `x` in tiles, `y` in floors. Always a whole
 * tile and floor: a hop goes from one crate's top to another's (or to the
 * empty tile of a wrong step), never from a point in the air. */
export interface Point {
	x: number;
	y: number;
}

/** A pickup just taken, for its little flourish. */
export interface Taken {
	age: number;
	floor: number;
	kind: Exclude<Pickup, null>;
}

export interface Game {
	/** Seconds of climb time since the first step: the clock the engine
	 * drains, which the server replays the steps against. */
	climbT: number;
	course: Course;
	fallT: number;
	from: Point;
	hopT: number;
	mode: Mode;
	phase: Phase;
	/** Hops asked for while one is still playing, in order. They play one
	 * after another, quicker while any wait, so every hop the climber makes
	 * is one the clipping sweep checks. */
	queue: Point[];
	run: Run;
	shake: number;
	/** Every step that counted, with its climb time, for the server's
	 * replay. */
	steps: ClimbStep[];
	taken: Taken[];
	team: Team;
	to: Point;
}

/** The tower a run climbs when the server issued none: the day's own, or
 * a fresh one. */
export const localSeed = (mode: Mode): number =>
	mode === "daily" ? dailySeed(dailyNumber()) : randomSeed();

export function newGame(
	mode: Mode,
	team: Team,
	phase: Phase,
	seed: number = localSeed(mode)
): Game {
	return {
		climbT: 0,
		course: makeCourse(seed),
		fallT: 0,
		from: { x: 0, y: 0 },
		hopT: 1,
		mode,
		phase,
		queue: [],
		run: newRun(),
		shake: 0,
		steps: [],
		taken: [],
		team,
		to: { x: 0, y: 0 },
	};
}

/** Climb time in whole milliseconds, as a step records it. */
export function climbMs(g: Game): number {
	return Math.round(g.climbT * 1000);
}

export function hopProgress(g: Game): number {
	return Math.min(1, g.hopT / HOP);
}

/**
 * Moves the climb's clock on to the earliest time the next step may have.
 * A frame counts for 50 ms at most, so on a slow device the clock falls
 * behind the player's keys, and the server would refuse the whole run as
 * too fast. Returns whether that emptied the clock.
 */
function catchUp(g: Game): boolean {
	const now = climbMs(g);
	const at = earliestNextStep(g.steps);
	if (at <= now) {
		return false;
	}
	g.climbT = at / 1000;
	return tick(g.run, (at - now) / 1000);
}

/**
 * Applies one step. Returns what changed: whether the run ended and the new
 * zone, if the step crossed into one.
 */
export function stepGame(
	g: Game,
	side: Side
): { fell: boolean; zone: number | null } {
	const zoneBefore = zoneIndex(g.run.floor);
	if (g.run.alive) {
		if (catchUp(g)) {
			return { fell: false, zone: null };
		}
		g.steps.push({ at: climbMs(g), side });
	}
	const result = move(g.run, g.course, side);
	const fell = result.kind === "fall";
	const target = { x: g.run.x, y: g.run.floor + (fell ? 1 : 0) };
	if (g.hopT < HOP) {
		g.queue.push(target);
	} else {
		g.from = g.to;
		g.to = target;
		g.hopT = 0;
	}
	if (fell) {
		g.shake = 0.35;
		return { fell, zone: null };
	}
	if (result.kind === "step" && result.pickup) {
		g.taken.push({ age: 0, floor: g.run.floor, kind: result.pickup });
	}
	const zoneNow = zoneIndex(g.run.floor);
	return { fell, zone: zoneNow === zoneBefore ? null : zoneNow };
}

/**
 * Moves time on. Returns `timedOut` on the frame the clock empties and
 * `done` once the fall or the slump has played out.
 */
export function advance(
	g: Game,
	dt: number
): { done: boolean; timedOut: boolean } {
	const { run } = g;
	let timedOut = false;
	if (g.phase === "playing" && run.started && run.alive) {
		// The clock drains in whole milliseconds of climb time, the steps'
		// own unit, so the server's replay drains it exactly as here.
		const before = climbMs(g);
		g.climbT += dt;
		timedOut = tick(run, (climbMs(g) - before) / 1000);
	}
	// Waiting hops play quicker, so the climber keeps up with the keys.
	g.hopT += dt * (1 + g.queue.length);
	while (g.hopT >= HOP && g.queue.length > 0) {
		g.hopT -= HOP;
		g.from = g.to;
		g.to = g.queue.shift() as Point;
	}
	if (
		!run.alive &&
		run.death === "fall" &&
		g.hopT > HOP &&
		g.queue.length === 0
	) {
		g.fallT += dt;
	}
	g.shake = Math.max(0, g.shake - dt);
	for (const taken of g.taken) {
		taken.age += dt;
	}
	g.taken = g.taken.filter((taken) => taken.age < 1);
	const settled =
		g.queue.length === 0 &&
		(run.death === "fall" ? g.fallT > 1.1 : g.hopT > 0.9);
	return { done: g.phase === "playing" && !run.alive && settled, timedOut };
}

/** Where the climber is now, in tiles and floors, and what he is doing. */
export interface Climber {
	/** 0 to 1 through a hop, 1 when standing. */
	hop: number;
	/** Seconds since the hop ended, for the landing. */
	landed: number;
	x: number;
	y: number;
}

export function climberAt(g: Game): Climber {
	const k = hopProgress(g);
	return {
		hop: k,
		landed: Math.max(0, g.hopT - HOP),
		x: g.from.x + (g.to.x - g.from.x) * k,
		y: g.from.y + (g.to.y - g.from.y) * k,
	};
}
