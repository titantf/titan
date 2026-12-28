// How many players are in each giveaway, for everything that shows it.
import { GiveawayEntryModel } from "@hype/db";

import type { ObjectId } from "./types";

interface CountedGiveaway {
	_id: ObjectId;
	entryCount: number;
	legacyId?: unknown;
}

/**
 * Entries by giveaway id. A giveaway of this site counts every entry on
 * itself; one from the old site came without that count, so its entries are
 * counted here (#4521).
 */
export async function giveawayEntryCounts(
	giveaways: readonly CountedGiveaway[]
): Promise<ReadonlyMap<string, number>> {
	const counts = new Map(giveaways.map((g) => [String(g._id), g.entryCount]));
	const imported = giveaways.filter((g) => g.legacyId !== undefined);
	if (imported.length === 0) {
		return counts;
	}
	const counted = await GiveawayEntryModel.aggregate<{
		_id: ObjectId;
		entries: number;
	}>([
		{ $match: { giveawayId: { $in: imported.map((g) => g._id) } } },
		{ $group: { _id: "$giveawayId", entries: { $sum: 1 } } },
	]);
	for (const { _id, entries } of counted) {
		counts.set(String(_id), entries);
	}
	return counts;
}
