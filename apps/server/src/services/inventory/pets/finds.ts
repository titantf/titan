// Which pets a player has found (#2592), read from the item history: every pet
// that was theirs at some time, sold or traded away or not. Nothing is stored
// for it, so the pet book and the leaderboard can't disagree.
//
// A pet inside a present somebody else wrapped is not found until it is open:
// the book would tell what is in it. ../ownership-counts has the same rule.
import { ItemHistoryModel, type mongoose } from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;

/** The fields of a history entry that `petFinds` reads. */
export interface FindEntry {
	event: string;
	holderId: ObjectId | null;
	itemId: ObjectId;
	serial: number;
}

export interface PetFind {
	itemId: string;
	serial: number;
	userId: string;
}

/** Who found which pet, once each. The entries of one pet come oldest first. */
export function petFinds(entries: Iterable<FindEntry>): PetFind[] {
	/** Who wrapped the pet, while it is a present. */
	const wrapper = new Map<number, string>();
	const finds = new Map<string, PetFind>();
	for (const { event, holderId, itemId, serial } of entries) {
		const holder = holderId ? String(holderId) : null;
		if (event === "wrapped" && holder) {
			wrapper.set(serial, holder);
		} else if (event === "unwrapped") {
			wrapper.delete(serial);
		}
		if (holder && (wrapper.get(serial) ?? holder) === holder) {
			finds.set(`${serial}:${holder}`, {
				itemId: String(itemId),
				serial,
				userId: holder,
			});
		}
	}
	return [...finds.values()];
}

/** The history of every copy of these items, for `petFinds`. */
export const historyOfItems = (itemIds: ObjectId[]): Promise<FindEntry[]> =>
	ItemHistoryModel.find(
		{ itemId: { $in: itemIds } },
		{ _id: 0, event: 1, holderId: 1, itemId: 1, serial: 1 }
	)
		.sort({ seq: 1, serial: 1 })
		.lean<FindEntry[]>()
		.exec();
