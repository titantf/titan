// The staff player pickers (team members, grants, gifts, sponsors) with the
// shared player ranking (#1056). Empty box: the staff member's recent
// contacts and the players online now. Typed: the staff search's matches
// (names, every SteamID format, profile links), the exact match first, then
// contacts and online players. Staff still find everyone: a block only takes
// a player out of the suggestions, never out of the search.
import { searchUsers as searchPlayers } from "../core/search";
import {
	matchTier,
	type PlayerSignal,
	rankMatches,
	rankRows,
	signalOf,
	suggestPlayers,
} from "../social/player-suggestions";
import { searchUsers, type UserRow, userRowsByIds } from "./users";

export type PickerUserRow = UserRow & {
	away?: boolean;
	online: boolean;
	reason: string | null;
};

/** Matches the staff search reads before ranking (more than it returns). */
const SEARCH_POOL = 20;

const withSignal = (
	row: UserRow,
	s: PlayerSignal | undefined
): PickerUserRow => ({
	...row,
	...(s?.away ? { away: true } : {}),
	online: s?.online ?? false,
	reason: s?.reason ?? null,
});

const NO_SIGNAL = signalOf(undefined, false);

const tierOf = (r: UserRow, q: string) =>
	matchTier(
		{ name: r.name, steamId: r.steamId, userId: r.id, username: r.username },
		q
	);

/**
 * The staff search's matches and those of the site search, the exact match
 * first. The staff search alone gives the players last seen, so among many
 * names that start the same it left out the player typed in full.
 */
export async function staffMatches(
	q: string,
	limit: number,
	now = new Date()
): Promise<UserRow[]> {
	const [{ items }, best] = await Promise.all([
		searchUsers({ limit, page: 1, q }, now),
		searchPlayers(q, limit),
	]);
	const known = new Set(items.map((r) => r.id));
	const missing = best.map((hit) => hit.userId).filter((id) => !known.has(id));
	return rankRows(
		[...items, ...(await userRowsByIds(missing, now))],
		() => NO_SIGNAL,
		(r) => tierOf(r, q)
	);
}

export async function pickerUsers(
	viewerId: string,
	q: string,
	limit: number,
	now = new Date()
): Promise<PickerUserRow[]> {
	const typed = q.trim();
	if (!typed) {
		const ranked = await suggestPlayers(viewerId, limit, now);
		const rows = await userRowsByIds(
			ranked.profiles.map((p) => String(p.userId)),
			now
		);
		return rows.map((r) => withSignal(r, ranked.signals.get(r.id)));
	}
	const items = await staffMatches(typed, Math.max(limit, SEARCH_POOL), now);
	const ranked = await rankMatches(
		viewerId,
		typed,
		items.map((r) => r.id),
		items.length,
		now
	);
	return rankRows(
		items,
		(r) => ranked.signals.get(r.id) ?? NO_SIGNAL,
		(r) => tierOf(r, typed)
	)
		.slice(0, limit)
		.map((r) => withSignal(r, ranked.signals.get(r.id)));
}
