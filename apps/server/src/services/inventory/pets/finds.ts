// Which pets a player has found (#2592), read from the item history: every pet
// that was theirs at some time, sold or traded away or not. Nothing is stored
// for it, so the pet book and the leaderboard can't disagree.
//
// A pet inside a present somebody else wrapped is not found until it is open:
// the book would tell what is in it. ../ownership-counts has the same rule.
import { ItemHistoryModel, mongoose } from "@hype/db";

import type { PetKind } from "./pet-def";

type ObjectId = mongoose.Types.ObjectId;

/** The fields of a history entry that `petFinds` reads. */
export interface FindEntry {
	at: Date;
	event: string;
	holderId: ObjectId | null;
	itemId: ObjectId;
	serial: number;
}

export interface PetFind {
	/** When they first had it, and could see what it is. */
	at: Date;
	itemId: string;
	serial: number;
	userId: string;
}

/** Who found which pet, once each. The entries of one pet come oldest first. */
export function petFinds(entries: Iterable<FindEntry>): PetFind[] {
	/** Who wrapped the pet, while it is a present. */
	const wrapper = new Map<number, string>();
	const finds = new Map<string, PetFind>();
	for (const { at, event, holderId, itemId, serial } of entries) {
		const holder = holderId ? String(holderId) : null;
		if (event === "wrapped" && holder) {
			wrapper.set(serial, holder);
		} else if (event === "unwrapped") {
			wrapper.delete(serial);
		}
		if (holder && (wrapper.get(serial) ?? holder) === holder) {
			const key = `${serial}:${holder}`;
			finds.set(key, {
				at: finds.get(key)?.at ?? at,
				itemId: String(itemId),
				serial,
				userId: holder,
			});
		}
	}
	return [...finds.values()];
}

/** The history of every copy of these items, for `petFinds`. */
const historyOfItems = (itemIds: ObjectId[]): Promise<FindEntry[]> =>
	ItemHistoryModel.find(
		{ itemId: { $in: itemIds } },
		{ _id: 0, at: 1, event: 1, holderId: 1, itemId: 1, serial: 1 }
	)
		.sort({ seq: 1, serial: 1 })
		.lean<FindEntry[]>()
		.exec();

/** Who found which pet of each species, one species after the other. */
export async function* findsBySpecies(
	kinds: ReadonlyMap<string, PetKind>,
	signal?: AbortSignal
): AsyncGenerator<{ finds: PetFind[]; species: number }> {
	const items = new Map<number, ObjectId[]>();
	for (const [itemId, { species }] of kinds) {
		items.set(species.id, [
			...(items.get(species.id) ?? []),
			new mongoose.Types.ObjectId(itemId),
		]);
	}
	for (const [species, itemIds] of items) {
		signal?.throwIfAborted();
		// biome-ignore lint/performance/noAwaitInLoops: one species at a time keeps the read of the history small
		const finds = petFinds(await historyOfItems(itemIds));
		yield { finds, species };
	}
}
