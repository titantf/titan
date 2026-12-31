/**
 * The Climb: how the server checks a finished run. The client sends the
 * steps it took and when; the server plays them through the same engine
 * the browser ran (./climb-engine) and keeps only what that replay says.
 * A client's own floor count is never read.
 *
 * Step times are climb time in milliseconds: the game's clock from the
 * first step, the same clock the engine drains. Zod free, so the browser
 * bundle can record steps with these types too.
 */

import {
	type Death,
	dailyNumber,
	dailySeed,
	makeCourse,
	move,
	newRun,
	type Side,
	tick,
} from "./climb-engine";

export type ClimbMode = "daily" | "free";

export interface ClimbStep {
	/** Milliseconds of climb time since the first step (the first is 0). */
	at: number;
	side: Side;
}

export const CLIMB_LIMITS = {
	/** A daily tower can still be started this long after its UTC day ends. */
	dailyGraceMs: 5 * 60_000,
	/** How far a run's climb time may run past the wall time from `start`
	 * to `finish`: the start request travels while the climb begins. */
	lateStartMs: 3000,
	/** The most steps one run may send. A floor takes one step, and no
	 * climber keeps up with the clock for this many. */
	maxSteps: 4000,
	/** Any `rateWindow` steps in a row take at least this long: a sustained
	 * 22 presses a second, quicker than a person taps two keys. */
	rateWindow: 8,
	rateWindowMs: 360,
	/** A run must be finished within this long of its start. */
	runTtlMs: 2 * 60 * 60_000,
} as const;

export type ReplayReject = "out-of-order" | "too-fast";

export type ReplayResult =
	| {
			/** Climb time of the last step that counted. */
			climbMs: number;
			coins: number;
			death: Death | null;
			floor: number;
			ok: true;
	  }
	| { ok: false; reason: ReplayReject };

/** Whether the step times could come from a person at the keys. */
export function checkStepTimes(
	steps: readonly ClimbStep[]
): ReplayReject | null {
	let prev = 0;
	for (let i = 0; i < steps.length; i += 1) {
		const { at } = steps[i] as ClimbStep;
		if (at < prev || (i === 0 && at !== 0)) {
			return "out-of-order";
		}
		prev = at;
		const back = i - CLIMB_LIMITS.rateWindow;
		if (
			back >= 0 &&
			at - (steps[back] as ClimbStep).at < CLIMB_LIMITS.rateWindowMs
		) {
			return "too-fast";
		}
	}
	return null;
}

/**
 * The earliest climb time the step after `steps` may have, by the same rule
 * `checkStepTimes` holds a run to. The game's clock stands still through a
 * long frame, so presses made at a fair pace can reach it closer together
 * than they were: it moves on to this time before it records the next one.
 */
export function earliestNextStep(steps: readonly ClimbStep[]): number {
	const back = steps.at(-CLIMB_LIMITS.rateWindow);
	return back ? back.at + CLIMB_LIMITS.rateWindowMs : 0;
}

/**
 * Plays the steps on the tower of `seed` through the engine: the clock
 * drains between steps exactly as it does in the browser, so a step the
 * clock had already run out before does not count, nor does any step after
 * a fall.
 */
export function replayClimb(
	seed: number,
	steps: readonly ClimbStep[]
): ReplayResult {
	const reject = checkStepTimes(steps);
	if (reject) {
		return { ok: false, reason: reject };
	}
	const course = makeCourse(seed);
	const run = newRun();
	let last = 0;
	let climbMs = 0;
	for (const step of steps) {
		if (!run.alive) {
			break;
		}
		if (tick(run, (step.at - last) / 1000)) {
			break;
		}
		last = step.at;
		climbMs = step.at;
		move(run, course, step.side);
	}
	return {
		climbMs,
		coins: run.coins,
		death: run.death,
		floor: run.floor,
		ok: true,
	};
}

/**
 * The daily tower a run may start on at `now`: today's, or yesterday's in
 * the first minutes after UTC midnight. Null for any other day.
 */
export function acceptDailyDay(day: number, now: Date): number | null {
	if (day === dailyNumber(now)) {
		return day;
	}
	const before = new Date(now.getTime() - CLIMB_LIMITS.dailyGraceMs);
	return day === dailyNumber(before) ? day : null;
}

/** The tower a run climbs: the day's own for a daily run, else `freeSeed`. */
export function runSeed(day: number | null, freeSeed: number): number {
	return day === null ? freeSeed : dailySeed(day);
}
