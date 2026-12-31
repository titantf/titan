// Which copies a player wears now (#1899): the ones a loadout row of any
// preset holds. The `loadoutSlot` of a copy is not that: it is the slot its
// next equip goes to, and it stays when the copy is taken off. So every "is
// this copy equipped?" (a gift, a swap, a reward, the item page) asks here.
import { weaponOfSlotId } from "@hype/contracts/weapon-loadout";
import { LoadoutSlotModel, mongoose } from "@hype/db";

import type { ClientSession, Id } from "./items";
import { wornCandidates } from "./marked-copies";
import { wornInSlot } from "./pets/pet-slot";
import type { WornCandidate } from "./worn-copy";
import { NOT_WRAPPED } from "./wrapped";

type ObjectId = mongoose.Types.ObjectId;
type HeldCopy = WornCandidate & { _id: ObjectId; itemId: ObjectId };

/** Loadout rows by preset (or its class layer), without some slots of it. */
export interface LoadoutRows {
	$or: { preset: number; slot: { $nin: number[] } }[];
}

const oid = (id: Id): ObjectId => new mongoose.Types.ObjectId(String(id));

/**
 * The ids of the copies `userId` wears in any preset (or only in `rows`), of
 * `itemIds` or of all their items. A row whose picked copy is gone wears the
 * copy that stands in for it, as the loadout shows (./worn-copy.ts); a weapon
 * slot and the Pet slot hold the picked copy or none. Inside a transaction pass
 * its `session`: an equip at the same moment writes the copy too, so one of the
 * two runs again and sees the other.
 */
export async function wornCopyIds(
	userId: Id,
	itemIds?: readonly Id[],
	session?: ClientSession | null,
	rows?: LoadoutRows
): Promise<Set<string>> {
	const found = await LoadoutSlotModel.find(
		{
			...rows,
			itemId: itemIds ? { $in: itemIds } : { $ne: null },
			userId,
		},
		{ inventoryId: 1, itemId: 1, slot: 1 }
	)
		.session(session ?? null)
		.lean();
	const worn = found.flatMap(({ _id, inventoryId, itemId, slot }) =>
		itemId ? [{ inventoryId, itemId, row: _id, slot }] : []
	);
	if (worn.length === 0) {
		return new Set();
	}
	// Of many copies of an item only these can be the worn one: the picked one,
	// one that looks different, and the oldest. The oldest is looked up per item:
	// a player can own thousands of copies of one.
	const oldest = await LoadoutSlotModel.aggregate<{ copy: ObjectId }>([
		{ $match: { _id: { $in: worn.map(({ row }) => row) } } },
		{ $group: { _id: "$itemId" } },
		{
			$lookup: {
				as: "copies",
				foreignField: "itemId",
				from: "store_inventory",
				localField: "_id",
				pipeline: [
					{ $match: { userId: oid(userId), ...NOT_WRAPPED } },
					{ $sort: { _id: 1 } },
					{ $limit: 1 },
					{ $project: { _id: 1 } },
				],
			},
		},
		{ $unwind: "$copies" },
		{ $project: { _id: 0, copy: "$copies._id" } },
	]).session(session ?? null);
	const ids = [
		...oldest.map(({ copy }) => copy),
		...worn.flatMap(({ inventoryId }) => (inventoryId ? [inventoryId] : [])),
	];
	const copies = await wornCandidates<HeldCopy>(
		{
			itemId: { $in: worn.map(({ itemId }) => itemId) },
			userId,
			...NOT_WRAPPED,
		},
		ids,
		{ itemId: 1, paint: 1, styles: 1, titleSize: 1, unusual: 1 },
		session
	);
	const copiesOf = Map.groupBy(copies, ({ itemId }) => String(itemId));
	return new Set(
		worn.flatMap(({ inventoryId, itemId, slot }) => {
			const held = copiesOf.get(String(itemId)) ?? [];
			const copy = weaponOfSlotId(slot)
				? held.find(({ _id }) => String(_id) === String(inventoryId))
				: wornInSlot(slot, held, inventoryId);
			return copy ? [String(copy._id)] : [];
		})
	);
}

/** Whether its owner wears this copy in any preset. */
export const isWorn = async (
	copy: { _id: unknown; itemId: Id; userId: Id },
	session?: ClientSession | null
): Promise<boolean> =>
	(await wornCopyIds(copy.userId, [copy.itemId], session)).has(
		String(copy._id)
	);
