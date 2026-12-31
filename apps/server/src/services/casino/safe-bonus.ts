// The one-off bonus staff can put on the active safe (#382). It is a number on
// the safe itself, apart from the pot, so it never makes the safe explode
// sooner. Whoever cracks the safe gets it with the pot (./safe.ts unlockSafe).
// A new safe starts without one, so it is gone when the safe ends.
import type { SafeBonus, SafeBonusResult } from "@hype/contracts/safe-bonus";
import { SafeModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { count } from "../social/post-words";
import { dollars, ordinal, queueInGameBroadcast } from "./common";
import { CasinoError } from "./errors";
import type { SafeDoc } from "./safe";

/** Safes from before the bonus have no such field. */
export const bonusOf = (safe: { bonus?: number | null }): number =>
	safe.bonus ?? 0;

/** What the safe pays: "$1,000", or "$1,000 and a bonus of $5,000". */
export function safeLoot(safe: { bonus?: number | null; pot: number }): string {
	const bonus = bonusOf(safe);
	return `$${dollars(safe.pot)}${bonus > 0 ? ` and a bonus of $${dollars(bonus)}` : ""}`;
}

/** The text of the daily Safe Report in Discord. */
export const safeReportText = (
	safe: Pick<SafeDoc, "attemptCount" | "bonus" | "number" | "pot">
): string =>
	`The ${ordinal(safe.number)} safe currently has ${safeLoot(safe)} with a total of ${count(safe.attemptCount, "unlock attempt")}.`;

/** What every game server says about a new, changed or removed bonus. */
function bonusLines(safe: SafeDoc, bonus: number) {
	const name = `${ordinal(safe.number)} safe`;
	if (bonus === 0) {
		return {
			chat: `{titanpink}Break the Safe{titanwhite}: staff took the bonus off the ${name}.`,
		};
	}
	const text = `the ${name} now has a bonus of $${dollars(bonus)} on top of its $${dollars(safe.pot)}`;
	return {
		center: `Break the Safe: ${text}`,
		chat: `{titanpink}Break the Safe{titanwhite}: ${text}. Crack it on {titanblue}titan.tf/arcade/breakthesafe{titanwhite}.`,
	};
}

/**
 * Set, change or (0) take off the bonus of the safe staff have on screen. The
 * safe is named, so a bonus sent while somebody cracks it never lands on the
 * next one. The two write the same row: when the bonus is first, the crack
 * runs again and pays it; when the crack is first, staff are told that nothing
 * was set.
 */
export async function setSafeBonus(
	staff: StaffActor,
	{ bonus, reason, safeId }: SafeBonus
): Promise<SafeBonusResult> {
	return await withTransaction(async (session) => {
		const safe = await SafeModel.findOneAndUpdate(
			{ _id: safeId, status: "active" },
			{ $set: { bonus } },
			{ returnDocument: "before", session }
		).lean<SafeDoc>();
		if (!safe) {
			throw new CasinoError(
				409,
				"SAFE_CHANGED",
				"This safe has just ended, so its bonus was not changed. Open the form again for the new safe."
			);
		}
		const before = bonusOf(safe);
		await logStaffAction(
			staff,
			`set the bonus on safe #${safe.number} (${safeId}) from $${dollars(before)} to $${dollars(bonus)}: ${reason}`,
			{ session }
		);
		if (bonus !== before) {
			await queueInGameBroadcast(bonusLines(safe, bonus), session);
		}
		return { bonus, safeNumber: safe.number };
	});
}
