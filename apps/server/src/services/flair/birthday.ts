// Birthday hats (`@hype/contracts/flair-birthday`): one avatar hat a year,
// given on the player's birthday and kept for good.
//
// The caller decides that it is the player's birthday (services/core/
// birthday.ts on eng/birthdays: `isBirthdayToday` in the player's own time
// zone) and passes the local year, so a birthday on 1 January in UTC+14 gets
// the new year's hat. This module only writes the unlock: once per player and
// year (the unique (steamId, itemId) index ends two calls at once with one
// row), source "birthday".
import { birthdayHatFor } from "@hype/contracts/flair-birthday";
import { FlairUnlockModel, type mongoose } from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";

export const BIRTHDAY_SOURCE = "birthday";

/**
 * Give the player the hat of `year` if they don't have it yet. Returns the
 * item id when the player owns it after the call, null when the year has no
 * hat (or there is no player). Safe to call on every birthday visit, inside
 * the caller's transaction when `session` is given.
 */
export async function giveBirthdayHat(
	steamId: string,
	year: number,
	session?: mongoose.ClientSession
): Promise<{ itemId: string; isNew: boolean } | null> {
	const itemId = birthdayHatFor(year);
	if (!(steamId && itemId)) {
		return null;
	}
	try {
		const res = await FlairUnlockModel.updateOne(
			{ itemId, steamId },
			{ $setOnInsert: { createdAt: new Date(), source: BIRTHDAY_SOURCE } },
			{ upsert: true, ...(session ? { session } : {}) }
		);
		return { isNew: res.upsertedCount > 0, itemId };
	} catch (error) {
		// Inside a transaction this error has ended it: the caller tries again.
		if (isDuplicateKeyError(error) && !session) {
			return { isNew: false, itemId };
		}
		throw error;
	}
}
