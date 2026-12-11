// Payload Push: the cart rolls past five checkpoints. Each has a sign with a
// number from 1 to 9. Say if the next sign is higher or lower than the last
// one; the same number counts as right. A wrong call stops the cart.
import type { Rng } from "./rng";
import { randInt } from "./rng";

export const CHECKPOINTS = 5;
export const SIGN_MIN = 1;
export const SIGN_MAX = 9;

export type Guess = "higher" | "lower";

/** Server only: the start sign and the five checkpoint signs. */
export interface PayloadPushSecret {
	signs: number[];
}

export interface PayloadPushMove {
	guess: Guess;
}

/** What the browser may see: only the signs the cart has reached. */
export interface PayloadPushBoard {
	checkpoints: number;
	/** Checkpoints passed with a right call. */
	position: number;
	/** The start sign, then one more per call (the last one may be the miss). */
	signs: number[];
	/** The last call was wrong: the cart stays at `position`. */
	stopped: boolean;
}

export const dealPayloadPush = (rng: Rng): PayloadPushSecret => ({
	signs: Array.from({ length: CHECKPOINTS + 1 }, () =>
		randInt(rng, SIGN_MIN, SIGN_MAX)
	),
});

export const isRightCall = (from: number, to: number, guess: Guess): boolean =>
	to === from || (guess === "higher" ? to > from : to < from);

/** Outcome: checkpoints passed, 0 to 5. */
export function viewPayloadPush(
	secret: PayloadPushSecret,
	moves: readonly PayloadPushMove[]
): { board: PayloadPushBoard; done: boolean; outcome: number } {
	let position = 0;
	let stopped = false;
	for (const move of moves) {
		if (stopped || position >= CHECKPOINTS) {
			break;
		}
		const from = secret.signs[position] ?? SIGN_MIN;
		const to = secret.signs[position + 1] ?? SIGN_MIN;
		if (isRightCall(from, to, move.guess)) {
			position += 1;
		} else {
			stopped = true;
		}
	}
	const seen = position + 1 + (stopped ? 1 : 0);
	return {
		board: {
			checkpoints: CHECKPOINTS,
			position,
			signs: secret.signs.slice(0, seen),
			stopped,
		},
		done: stopped || position >= CHECKPOINTS,
		outcome: position,
	};
}

export const payloadPushLegal = (
	secret: PayloadPushSecret,
	moves: readonly PayloadPushMove[],
	move: PayloadPushMove
): boolean =>
	(move.guess === "higher" || move.guess === "lower") &&
	!viewPayloadPush(secret, moves).done;

/** The call that is right more often for a sign (a tie goes to "higher"). */
export const betterCall = (sign: number): Guess =>
	sign - SIGN_MIN <= SIGN_MAX - sign ? "higher" : "lower";
