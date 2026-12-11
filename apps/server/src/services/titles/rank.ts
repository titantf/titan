// Picking the winner of a title. Pure: no database, no clock.
//
// Order: the higher number wins. A tie goes to the player who reached that
// number first; when the time is not known (or is the same), to the lower
// user id. The order never depends on the order the rows came in.
import { REGION_OWNER_XP_BOOST_PCT } from "@hype/contracts/titles-catalog";

export interface Ranked {
	/** When the player reached `value`, null when the data cannot tell. */
	reachedAt: Date | null;
	userId: string;
	value: number;
}

export function compareRanked(a: Ranked, b: Ranked): number {
	if (a.value !== b.value) {
		return b.value - a.value;
	}
	const at = a.reachedAt?.getTime() ?? null;
	const bt = b.reachedAt?.getTime() ?? null;
	if (at !== null && bt !== null && at !== bt) {
		return at - bt;
	}
	// A known time beats an unknown one.
	if ((at === null) !== (bt === null)) {
		return at === null ? 1 : -1;
	}
	if (a.userId === b.userId) {
		return 0;
	}
	return a.userId < b.userId ? -1 : 1;
}

/** Best first. Does not change the input. */
export const rank = <T extends Ranked>(rows: readonly T[]): T[] =>
	[...rows].sort(compareRanked);

/** The winner: the best row that reaches the minimum, or null (the title rests). */
export function pickWinner<T extends Ranked>(
	rows: readonly T[],
	minimum: number
): T | null {
	const [best] = rank(rows.filter((row) => row.value >= minimum));
	return best ?? null;
}

/**
 * The XP a region owner would have earned without the owner's boost: what
 * the race compares, so the bonus never helps to keep the title. Rounded
 * down (never in the holder's favour).
 */
export const withoutOwnerBoost = (xp: number): number =>
	Math.floor((xp * 100) / (100 + REGION_OWNER_XP_BOOST_PCT));
