// Locker Match: eight resupply lockers hold four pairs. A try opens two
// lockers; a pair stays open, a miss closes again on the next pick. Seven tries.
// With a perfect memory seven tries are always enough, and six are not (see
// the test).
import type { Rng } from "./rng";
import { shuffled } from "./rng";

export const LOCKER_KINDS = ["sandvich", "key", "bottle", "gift"] as const;
export type LockerKind = (typeof LOCKER_KINDS)[number];

export const LOCKER_COUNT = LOCKER_KINDS.length * 2;
export const PAIRS = LOCKER_KINDS.length;
export const TRIES = 7;

/** Server only: what is in each locker. */
export interface LockerMatchSecret {
	lockers: LockerKind[];
}

export interface LockerMatchMove {
	/** 0 to 7. */
	locker: number;
}

/** What the browser may see: only the lockers that are open right now. */
export interface LockerMatchBoard {
	/** The content of each open locker; null while it is closed. */
	lockers: (LockerKind | null)[];
	/** Lockers of a found pair: they stay open. */
	matched: boolean[];
	/** The two lockers of the last try, when it was a miss (still open). */
	miss: [number, number] | null;
	/** The first locker of the try in progress. */
	open: number | null;
	pairs: number;
	triesLeft: number;
}

export const dealLockerMatch = (rng: Rng): LockerMatchSecret => ({
	lockers: shuffled(rng, [...LOCKER_KINDS, ...LOCKER_KINDS]),
});

/** Outcome: pairs found, 0 to 4. */
export function viewLockerMatch(
	secret: LockerMatchSecret,
	moves: readonly LockerMatchMove[]
): { board: LockerMatchBoard; done: boolean; outcome: number } {
	const matched = secret.lockers.map(() => false);
	let open: number | null = null;
	let miss: [number, number] | null = null;
	let tries = 0;
	let pairs = 0;
	for (const { locker } of moves) {
		if (tries >= TRIES || pairs >= PAIRS) {
			break;
		}
		if (open === null) {
			open = locker;
			miss = null;
			continue;
		}
		tries += 1;
		if (secret.lockers[open] === secret.lockers[locker]) {
			matched[open] = true;
			matched[locker] = true;
			pairs += 1;
		} else {
			miss = [open, locker];
		}
		open = null;
	}
	const visible = (index: number) =>
		// biome-ignore lint/suspicious/noUnnecessaryConditions: the loop above can leave miss set; Biome loses that reassignment
		matched[index] || open === index || miss?.includes(index);
	return {
		board: {
			lockers: secret.lockers.map((kind, index) =>
				visible(index) ? kind : null
			),
			matched,
			miss,
			open,
			pairs,
			triesLeft: TRIES - tries,
		},
		done: tries >= TRIES || pairs >= PAIRS,
		outcome: pairs,
	};
}

export function lockerMatchLegal(
	secret: LockerMatchSecret,
	moves: readonly LockerMatchMove[],
	move: LockerMatchMove
): boolean {
	const { board, done } = viewLockerMatch(secret, moves);
	return (
		!done &&
		Number.isInteger(move.locker) &&
		move.locker >= 0 &&
		move.locker < LOCKER_COUNT &&
		!board.matched[move.locker] &&
		board.open !== move.locker
	);
}
