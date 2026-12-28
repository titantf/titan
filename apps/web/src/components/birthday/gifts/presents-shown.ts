/**
 * Which of the owner's presents the profile shows (bun-tested, React-free).
 * The profile's small slot (received-presents-slot.tsx) asks this before it
 * loads the presents chunk, and the list itself (received-presents.tsx)
 * shows the same presents, so the two never disagree.
 */
import type { BirthdayGift } from "@hype/contracts/birthday-gifts";

/** Heading of the presents section outside the birthday banner. */
export const PRESENTS_TITLE = "Birthday presents to unwrap";

/**
 * The presents in the list: all of them inside the birthday banner, only the
 * wrapped ones outside it (`standalone`, other days: presents never expire).
 */
export function shownPresents(
	gifts: readonly BirthdayGift[],
	standalone: boolean
): BirthdayGift[] {
	return standalone ? gifts.filter((g) => g.state === "wrapped") : [...gifts];
}

/**
 * True when the profile has something to show: a present in the list, or the
 * present a notification links to (`?present=`), which opens in a dialog even
 * when the list leaves it out.
 */
export function hasPresentsToShow(
	gifts: readonly BirthdayGift[],
	standalone: boolean,
	presentId?: string
): boolean {
	return (
		shownPresents(gifts, standalone).length > 0 ||
		(presentId !== undefined && gifts.some((g) => g.id === presentId))
	);
}

/**
 * True when the next page must be read before anyone can tell what to show:
 * nothing on the pages read so far is in the list, or the present a
 * notification links to is not among them. A present stays wrapped until it is
 * opened, however many newer ones came after it (#4321).
 */
export function mustReadOn(
	gifts: readonly BirthdayGift[],
	hasNextPage: boolean,
	standalone: boolean,
	presentId?: string
): boolean {
	return (
		hasNextPage &&
		(shownPresents(gifts, standalone).length === 0 ||
			(presentId !== undefined && !gifts.some((g) => g.id === presentId)))
	);
}
