// A small seeded generator (Lehmer), so one seed always deals the same board
// and the same reward: in the tests, in the preview and on the server.
// It is for repeatable rules, not for secrecy: the real server must draw each
// play's seed from a cryptographic source and never send it to the browser.

const MODULUS = 2_147_483_647;
const MULTIPLIER = 48_271;

/** Returns numbers in [0, 1). */
export type Rng = () => number;

export function seededRng(seed: number): Rng {
	// 1..MODULUS-1: the generator stays at 0 forever when it starts there.
	let state = (Math.abs(Math.trunc(seed)) % (MODULUS - 1)) + 1;
	const next = () => {
		state = (state * MULTIPLIER) % MODULUS;
		return state / MODULUS;
	};
	// Seeds that are close together start out close together: skip that part.
	next();
	next();
	next();
	return next;
}

/**
 * A separate generator for one part of a play (0 = the board, 1 = the
 * rewards), so how a player moves never shifts what the reward roll gives.
 */
export const streamRng = (seed: number, stream: number): Rng =>
	seededRng(seed * 31 + stream * 7919 + 17);

/** Whole number from `min` to `max`, both included. */
export const randInt = (rng: Rng, min: number, max: number): number =>
	min + Math.floor(rng() * (max - min + 1));

/** True once in `n` draws on average. */
export const oneIn = (rng: Rng, n: number): boolean => rng() < 1 / n;

/** A shuffled copy (Fisher-Yates). */
export function shuffled<T>(rng: Rng, items: readonly T[]): T[] {
	const out = [...items];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = randInt(rng, 0, i);
		const a = out[i] as T;
		out[i] = out[j] as T;
		out[j] = a;
	}
	return out;
}
