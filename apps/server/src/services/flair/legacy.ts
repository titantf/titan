// The legacy medals (flair kind `badge`): who holds which is read from the
// Titan 2 roster (`LegacyVeteranModel`, filled only by packages/migrate),
// never stored as an unlock and never written by a request. A roster entry
// holds exactly one medal: Titan 1 without a join date, Titan 2 Legacy with
// the year it joined (`legacyBadgeOf`, `@hype/contracts/flair-legacy`).
import { legacyBadgeOf } from "@hype/contracts/flair-catalog";
import { LegacyVeteranModel } from "@hype/db";

/** The medal a player holds and its year (null for Titan 1). */
export interface LegacyBadge {
	id: string;
	year: number | null;
}

/** The player's legacy medal, or null when they were not on Titan 2 (one indexed lookup). */
export async function heldLegacyBadge(
	steamId: string
): Promise<LegacyBadge | null> {
	if (!steamId) {
		return null;
	}
	const row = await LegacyVeteranModel.findOne(
		{ steamId },
		{ _id: 0, joinedAt: 1 }
	).lean<{ joinedAt?: Date | null }>();
	return row ? legacyBadgeOf(row.joinedAt ?? null) : null;
}
