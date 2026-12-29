// What was added up from a player's item history, kept for the players with a
// long one (#4195): the pages of two collections went through 27,000 to 33,000
// entries each time somebody opened them.
//
// The history is append-only (packages/db item-history.ts refuses every update
// and delete), so the number of a player's entries says whether it changed.
// Counting them reads the index only. The number is read before the entries: a
// new entry in between is in the result already, and the next look adds up
// again. So a kept result is never behind.
import { ItemHistoryModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/** Shorter histories are added up each time: that is quick, and nothing is kept. */
const LONG_FROM = 2000;
/** The players opened last. Each result can have a line for every store item. */
const PLAYERS_KEPT = 50;

interface Kept<T> {
	entries: number;
	result: Promise<T>;
}

/** `read`, but not again for a long history without a new entry. */
export function keepLongHistories<T>(
	read: (userId: ObjectId) => Promise<T>,
	longFrom = LONG_FROM
): (userId: ObjectId) => Promise<T> {
	const kept = new Map<string, Kept<T>>();
	return async (userId) => {
		const entries = await ItemHistoryModel.countDocuments({ userIds: userId });
		if (entries < longFrom) {
			return read(userId);
		}
		const key = String(userId);
		const known = kept.get(key);
		const same = known?.entries === entries ? known : undefined;
		const now = same ?? { entries, result: read(userId) };
		// Last in the map: opened last.
		kept.delete(key);
		kept.set(key, now);
		const [oldest] = kept.keys();
		if (kept.size > PLAYERS_KEPT && oldest) {
			kept.delete(oldest);
		}
		try {
			return await now.result;
		} catch (error) {
			if (kept.get(key) === now) {
				kept.delete(key);
			}
			throw error;
		}
	};
}
