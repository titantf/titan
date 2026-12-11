// What every Fort Fortune action runs with: the transaction, the server's
// clock and the server's RNG. Tests pass their own clock and RNG.
import { randomInt } from "@hype/db/lib/fair";

import type { Session } from "./board";

export interface FortuneRng {
	/** Integer in [min, max). */
	int: (min: number, max: number) => number;
}

/** The crypto RNG of @hype/db/lib/fair: every reel, pick and shuffle. */
export const FAIR_RNG: FortuneRng = { int: randomInt };

export interface FortuneCtx {
	now: Date;
	rng: FortuneRng;
	session: Session;
}

export interface FortuneOptions {
	now?: Date;
	rng?: FortuneRng;
}

/** A Fisher-Yates shuffle with the context's RNG. */
export function shuffleWith<T>(rng: FortuneRng, list: readonly T[]): T[] {
	const out = [...list];
	for (let i = out.length - 1; i > 0; i -= 1) {
		const j = rng.int(0, i + 1);
		[out[i], out[j]] = [out[j] as T, out[i] as T];
	}
	return out;
}
