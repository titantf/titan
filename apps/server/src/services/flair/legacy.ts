// The legacy medals (flair kind `badge`): who holds which is read from the
// Titan 2 roster (`LegacyVeteranModel`, filled only by packages/migrate) and
// from the Titan 3 number, never stored as an unlock and never written by a
// request. A roster entry's
// own medal is Titan 1 without a join date, Titan 2 Legacy with the year it
// joined (`legacyBadgeOf`, `@hype/contracts/flair-legacy`). A Titan 1 veteran
// came over to Titan 2 too, so they also hold the Titan 2 Legacy medal, with
// no year (#1331). The Titan 3 medal has the same rule for this Titan: every
// player with a Titan 3 number (packages/db lib/member-numbers.ts) holds it, so
// players from before the medal hold it too (#1430).
import {
	LEGACY_BADGE_TITAN1,
	LEGACY_BADGE_TITAN2,
	LEGACY_BADGE_TITAN3,
	legacyBadgeOf,
} from "@hype/contracts/flair-catalog";
import { LegacyVeteranModel, UserModel } from "@hype/db";

import { joinDateOrNull, TITAN2_FIRST_JOIN } from "../core/join-date";

/** The medal a player holds and its year (null for any but a dated Titan 2 one). */
export interface LegacyBadge {
	id: string;
	year: number | null;
}

/** A roster entry's dates, each null when not known. */
export interface RosterEntry {
	/** The first thing the old site recorded of a player without a join date. */
	firstActivityAt: Date | null;
	/** Null for Titan 1. */
	joinedAt: Date | null;
}

/** A stored roster row with its dates checked. */
const entryOf = (row: Partial<RosterEntry>): RosterEntry => ({
	firstActivityAt: joinDateOrNull(row.firstActivityAt),
	joinedAt: joinDateOrNull(row.joinedAt),
});

/** The player's roster entry, or null when they were not on Titan 2 (one indexed lookup). */
export async function legacyRosterEntry(
	steamId: string
): Promise<RosterEntry | null> {
	if (!steamId) {
		return null;
	}
	const row = await LegacyVeteranModel.findOne(
		{ steamId },
		{ _id: 0, firstActivityAt: 1, joinedAt: 1 }
	).lean<Partial<RosterEntry>>();
	return row ? entryOf(row) : null;
}

/** `rosterJoinDate` of a roster entry that is read already. */
export const joinDateOfEntry = (row: RosterEntry | null): Date | null =>
	row ? (row.joinedAt ?? row.firstActivityAt ?? TITAN2_FIRST_JOIN) : null;

/**
 * The day a roster player was first there, or null when they were not on
 * Titan 2. Titan 1 players have no join date: the first thing the old site
 * recorded of them, else the day before which they were there.
 */
export async function rosterJoinDate(steamId: string): Promise<Date | null> {
	return joinDateOfEntry(await legacyRosterEntry(steamId));
}

/** `rosterJoinDate` of many players in one read; without those not on Titan 2. */
export async function rosterJoinDates(
	steamIds: readonly string[]
): Promise<Map<string, Date | null>> {
	const rows = await LegacyVeteranModel.find(
		{ steamId: { $in: [...steamIds] } },
		{ _id: 0, firstActivityAt: 1, joinedAt: 1, steamId: 1 }
	).lean<(Partial<RosterEntry> & { steamId: string })[]>();
	return new Map(
		rows.map((row) => [row.steamId, joinDateOfEntry(entryOf(row))])
	);
}

const badgeOfEntry = (row: RosterEntry | null): LegacyBadge | null =>
	row ? legacyBadgeOf(row.joinedAt) : null;

/** The player's own medal from the roster, or null when they were not on Titan 2. */
export async function heldLegacyBadge(
	steamId: string
): Promise<LegacyBadge | null> {
	return badgeOfEntry(await legacyRosterEntry(steamId));
}

/** Whether the player is on Titan 3: they have a Titan 3 number (from 1). */
const onTitan3 = async (steamId: string): Promise<boolean> =>
	Boolean(
		steamId && (await UserModel.exists({ steamId, titan3Number: { $gt: 0 } }))
	);

/**
 * Every legacy medal the player may wear, the roster entry's own first: with
 * it the Titan 2 Legacy medal (no year) for a Titan 1 veteran, then the
 * Titan 3 medal. A caller that needs the roster entry too gives its read
 * (`entry`), so that it is read once.
 */
export async function heldLegacyBadges(
	steamId: string,
	entry: Promise<RosterEntry | null> = legacyRosterEntry(steamId)
): Promise<LegacyBadge[]> {
	const [row, titan3] = await Promise.all([entry, onTitan3(steamId)]);
	const own = badgeOfEntry(row);
	const held: LegacyBadge[] = own ? [own] : [];
	if (own?.id === LEGACY_BADGE_TITAN1) {
		held.push({ id: LEGACY_BADGE_TITAN2, year: null });
	}
	if (titan3) {
		held.push({ id: LEGACY_BADGE_TITAN3, year: null });
	}
	return held;
}
