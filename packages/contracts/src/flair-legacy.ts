// Legacy medals: one flair badge for each Titan a player was on. Zod free, for
// client bundles.
//
// Nobody buys or is given a medal. The first two are for players of Titan 2,
// the legacy PHP site before this one: the server reads them from its roster
// (`LegacyVeteran` in packages/db, filled from Titan 2's `user` table by
// packages/migrate). Titan 2 kept no join date for the accounts it inherited
// from Titan 1 (`joined = 0`), so those players wear the Titan 1 medal; every
// other Titan 2 account wears the Titan 2 Legacy medal with its join year.
//
// The Titan 3 medal follows the same rule for this Titan (#1430): every player
// of Titan 3 holds it, from its launch on, by their Titan 3 number.

/** Titan 2 accounts with no join date: they came over from Titan 1. */
export const LEGACY_BADGE_TITAN1 = "badge-titan1";

/** Every other Titan 2 account; the medal carries the year they joined. */
export const LEGACY_BADGE_TITAN2 = "badge-titan2-legacy";

/** Every player with a Titan 3 number: they signed in or played since its launch. */
export const LEGACY_BADGE_TITAN3 = "badge-titan3";

/** The first year Titan 2 recorded join dates (the first dated join is 13 June 2018). */
export const TITAN2_FIRST_YEAR = 2018;

/** The last year a medal can carry (four digits on the clasp). */
export const LEGACY_BADGE_LAST_YEAR = 9999;

/** The year engraved on a medal: the UTC year of the join date. */
export const legacyBadgeYear = (joinedAt: Date): number =>
	joinedAt.getUTCFullYear();

/**
 * The medal a roster entry earns, with its year: the Titan 1 medal when
 * Titan 2 kept no join date, else the Titan 2 Legacy medal of that year.
 */
export function legacyBadgeOf(joinedAt: Date | null): {
	id: string;
	year: number | null;
} {
	return joinedAt
		? { id: LEGACY_BADGE_TITAN2, year: legacyBadgeYear(joinedAt) }
		: { id: LEGACY_BADGE_TITAN1, year: null };
}

/** A stored or sent badge year if it is a year a medal can carry, else undefined. */
export function cleanBadgeYear(raw: unknown): number | undefined {
	return typeof raw === "number" &&
		Number.isInteger(raw) &&
		raw >= TITAN2_FIRST_YEAR &&
		raw <= LEGACY_BADGE_LAST_YEAR
		? raw
		: undefined;
}
