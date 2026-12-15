// The XP side of the player's ledger. Every place that raises `Profile.score`
// calls `recordXpEntry` in the same transaction, with the score after the
// raise and what caused it, so the XP rows and the score cannot drift apart.
// The wallet ledger's reason names and refs are reused (`game:roundWon`,
// `farm.harvest`, ref GameEvent / FarmHarvest), so one table describes both.
import { type mongoose, XpEntryModel } from "@hype/db";

export interface XpLedgerLine {
	meta?: Record<string, unknown>;
	reason: string;
	ref?: { id: mongoose.Types.ObjectId | string; type: string };
}

/**
 * One XP row: `xp` added, `scoreAfter` the profile's score right after it.
 * Nothing is written for zero, negative or unsafe amounts.
 */
export async function recordXpEntry(
	userId: mongoose.Types.ObjectId | string,
	xp: number,
	scoreAfter: number,
	line: XpLedgerLine,
	session: mongoose.ClientSession
): Promise<void> {
	if (!(Number.isSafeInteger(xp) && xp > 0)) {
		return;
	}
	await XpEntryModel.create(
		[
			{
				balanceAfter: scoreAfter,
				delta: xp,
				meta: line.meta,
				reason: line.reason,
				refId: line.ref ? String(line.ref.id) : undefined,
				refType: line.ref?.type,
				userId,
			},
		],
		{ session }
	);
}
