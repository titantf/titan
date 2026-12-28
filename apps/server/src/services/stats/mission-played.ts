// Who did not play in an MvM run (#3179): they had no class in all of a wave or
// run. It does not count for them, and the pages do not list them.

/** A saved row that does not count without a second AFK is one without a class. */
const satOut = ({ afk, afkSec }: { afk?: unknown; afkSec?: unknown }) =>
	afk === true && afkSec === 0;

/** The same rows in a query: a player's runs without the ones they sat out. */
export const PLAYED = { $nor: [{ afk: true, afkSec: 0 }] };

/** The rows of the players who played. */
export const whoPlayed = <T extends { afk?: unknown; afkSec?: unknown }>(
	rows: readonly T[]
): T[] => rows.filter((row) => !satOut(row));
