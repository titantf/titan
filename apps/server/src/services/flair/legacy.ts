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

/** The medal a player holds and its year (null for any but a dated Titan 2 one). */
export interface LegacyBadge {
	id: string;
	year: number | null;
}

/** The player's roster entry (null join date for Titan 1), or null when they were not on Titan 2 (one indexed lookup). */
export async function legacyRosterEntry(
	steamId: string
): Promise<{ joinedAt: Date | null } | null> {
	if (!steamId) {
		return null;
	}
	const row = await LegacyVeteranModel.findOne(
		{ steamId },
		{ _id: 0, joinedAt: 1 }
	).lean<{ joinedAt?: Date | null }>();
	return row ? { joinedAt: row.joinedAt ?? null } : null;
}

/** The player's own medal from the roster, or null when they were not on Titan 2. */
export async function heldLegacyBadge(
	steamId: string
): Promise<LegacyBadge | null> {
	const row = await legacyRosterEntry(steamId);
	return row ? legacyBadgeOf(row.joinedAt) : null;
}

/** Whether the player is on Titan 3: they have a Titan 3 number (from 1). */
const onTitan3 = async (steamId: string): Promise<boolean> =>
	Boolean(
		steamId && (await UserModel.exists({ steamId, titan3Number: { $gt: 0 } }))
	);

/**
 * Every legacy medal the player may wear, the roster entry's own first: with
 * it the Titan 2 Legacy medal (no year) for a Titan 1 veteran, then the
 * Titan 3 medal.
 */
export async function heldLegacyBadges(
	steamId: string
): Promise<LegacyBadge[]> {
	const [own, titan3] = await Promise.all([
		heldLegacyBadge(steamId),
		onTitan3(steamId),
	]);
	const held: LegacyBadge[] = own ? [own] : [];
	if (own?.id === LEGACY_BADGE_TITAN1) {
		held.push({ id: LEGACY_BADGE_TITAN2, year: null });
	}
	if (titan3) {
		held.push({ id: LEGACY_BADGE_TITAN3, year: null });
	}
	return held;
}
