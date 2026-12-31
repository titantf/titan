// The rules of Slide (#6313): the player picks a target, a reel stops on a
// multiplier, and the bet pays the target when the reel got that far. Read by
// the server and the page. Imports only the rules it stands on
// (zod-free.test.ts): the reel stops where a rocket of crash would.
import { CRASH_MIN_AUTO, CRASH_TOP, crashPoint } from "./crash-rules";
import { ROULETTE_POCKETS } from "./roulette-rules";

/** 1.01x and 100.00x. */
export const SLIDE_MIN_TARGET = CRASH_MIN_AUTO;
export const SLIDE_MAX_TARGET = CRASH_TOP;
export const SLIDE_DEFAULT_TARGET = 200;
/** The targets the page offers with one press. */
export const SLIDE_TARGETS = [150, 200, 300, 500, 1000, 2500, 10_000] as const;

/** Where the reel stops for a draw `u` in [0, 1). */
export const slideResult = crashPoint;

/** The chance to reach `target`: (36/37) / target, so the table keeps 1/37. */
export const slideChance = (target: number): number =>
	(100 * (ROULETTE_POCKETS - 1)) / (ROULETTE_POCKETS * target);

export const slideWon = (result: number, target: number): boolean =>
	result >= target;
