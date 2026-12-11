// XP earned per player per UTC day: the rollup behind the profile activity
// graph. Every place that adds XP to `Profile.score` calls `recordXpDay` in
// the same transaction, so the day rows and the score can never drift apart.
import type { mongoose } from "@hype/db";
import { XpDayModel } from "@hype/db";

/** "YYYY-MM-DD" of the UTC day of `at`. */
export const xpDayKey = (at: Date) => at.toISOString().slice(0, 10);

/**
 * Add `xp` to the player's row of the UTC day of `at` (the server's own
 * clock, never a time sent by a game server or a browser). Nothing is written
 * for zero or negative amounts.
 */
export async function recordXpDay(
	steamId: string | null | undefined,
	xp: number,
	session: mongoose.ClientSession,
	at: Date = new Date()
): Promise<void> {
	if (!(steamId && Number.isSafeInteger(xp) && xp > 0)) {
		return;
	}
	await XpDayModel.updateOne(
		{ date: xpDayKey(at), steamId },
		{ $inc: { xp } },
		{ session, upsert: true }
	);
}
