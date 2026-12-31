// The slots of one exact copy: the Pet slot (#1608) and the mini hats (#1998).
// Two pets of one species and rarity share a catalogue item, and so do a hat
// with an Unusual effect and one without. These slots go by the copy its owner
// picked (`inventoryId`) and by nothing else: another copy of the same item
// never takes its place.
import { MINI_HAT_SLOT_IDS } from "@hype/contracts/mini-hats";
import { PET_SLOT_ID } from "@hype/contracts/pets";
import { InventoryItemModel, LoadoutSlotModel, type mongoose } from "@hype/db";

import { InventoryError } from "../errors";
import { readPresets } from "../presets/list";
import { type WornCandidate, wornCopyOf } from "../worn-copy";
import { NOT_WRAPPED } from "../wrapped";

export const EXACT_COPY_SLOT_IDS: readonly number[] = [
	PET_SLOT_ID,
	...MINI_HAT_SLOT_IDS,
];

/** Whether this slot is of one exact copy. */
export const isExactCopySlot = (slot: number): boolean =>
	EXACT_COPY_SLOT_IDS.includes(slot);

/** The copy worn in a slot: in one of an exact copy only the very one that was picked. */
export const wornInSlot = <T extends WornCandidate & { _id: unknown }>(
	slot: number,
	copies: readonly T[],
	picked?: unknown
): T | undefined =>
	isExactCopySlot(slot)
		? copies.find((copy) => String(copy._id) === String(picked))
		: wornCopyOf(copies, picked);

/** Refuse a copy of a pet item that is no pet: a definition staff gave by hand. */
export function assertRealPet(copy: { pet?: unknown }): void {
	if (!copy.pet) {
		throw new InventoryError(400, "WRONG_SLOT", "This item is not a pet.");
	}
}

/**
 * Put a pet in the Pet slot of each of the player's presets that has none (#2012). A slot with
 * a pet in it is left alone, also when it was filled this very moment: the
 * unique key of the slot then stops the caller's transaction. Returns how many.
 */
export async function wearWhereEmpty(
	owner: { steamId: string; userId: mongoose.Types.ObjectId },
	pet: { _id: mongoose.Types.ObjectId; itemId: mongoose.Types.ObjectId },
	session: mongoose.ClientSession
): Promise<number> {
	const rows = await LoadoutSlotModel.find(
		{ slot: PET_SLOT_ID, userId: owner.userId },
		{ preset: 1 },
		{ session }
	).lean();
	const taken = new Set(rows.map((row) => row.preset));
	const { presets } = await readPresets(owner.userId, session);
	const empty = presets.flatMap(({ id }) => (taken.has(id) ? [] : id));
	if (empty.length > 0) {
		await LoadoutSlotModel.insertMany(
			empty.map((preset) => ({
				inventoryId: pet._id,
				itemId: pet.itemId,
				preset,
				slot: PET_SLOT_ID,
				steamId: owner.steamId,
				userId: owner.userId,
			})),
			{ session }
		);
	}
	return empty.length;
}

/**
 * Empty every slot of an exact copy its owner no longer has, or has as a wrapped
 * present, in every preset. Returns how many. Part of `pruneLoadout`, which
 * every path that takes a copy away calls in its own transaction.
 */
export async function takeOffLostCopies(
	userId: string | mongoose.Types.ObjectId,
	session?: mongoose.ClientSession
): Promise<number> {
	const rows = await LoadoutSlotModel.find(
		{ slot: { $in: EXACT_COPY_SLOT_IDS }, userId },
		{ inventoryId: 1 },
		{ session }
	).lean();
	if (rows.length === 0) {
		return 0;
	}
	const picked = rows.flatMap((row) => row.inventoryId ?? []);
	const kept = new Set(
		(
			await InventoryItemModel.distinct(
				"_id",
				{ _id: { $in: picked }, userId, ...NOT_WRAPPED },
				{ session }
			)
		).map(String)
	);
	const gone = rows.filter((row) => !kept.has(String(row.inventoryId)));
	if (gone.length === 0) {
		return 0;
	}
	const { deletedCount } = await LoadoutSlotModel.deleteMany(
		{ _id: { $in: gone.map((row) => row._id) } },
		{ session }
	);
	return deletedCount;
}
