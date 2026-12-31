// The guilds a player without one can join now, for /guilds/discover.
import type { BoardRow } from "../types";

/** How many the page shows: the board has the rest. */
export const OPEN_GUILDS_SHOWN = 6;

/**
 * Guilds with a free seat that a player can get into: the ones that invited
 * them first (also when only invited players get in, or the board's list ends
 * before them), then the ones anyone may join, then the ones that take
 * requests, each in board order. Other invite-only guilds and full guilds are
 * left out.
 */
export function openGuilds(
	rows: readonly BoardRow[],
	invited: readonly BoardRow[] = []
): BoardRow[] {
	const listed = new Map(rows.map((row) => [row.guild.id, row]));
	const invites = new Set(invited.map((row) => row.guild.id));
	const others = rows.filter((row) => !invites.has(row.guild.id));
	return [
		// The board's own row knows the guild's place.
		...invited.map((row) => listed.get(row.guild.id) ?? row),
		...others.filter((row) => row.joinMode === "open"),
		...others.filter((row) => row.joinMode === "request"),
	]
		.filter((row) => row.memberCount < row.seats)
		.slice(0, OPEN_GUILDS_SHOWN);
}
