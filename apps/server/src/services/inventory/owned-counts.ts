// How many copies of each item a player has. Its own file, so the collection
// book's sections can be read without the whole inventory read side.
import {
	type CollectionSlotModel,
	InventoryItemModel,
	mongoose,
} from "@hype/db";

type ObjectId = mongoose.Types.ObjectId;
type Id = string | ObjectId;

export const oid = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

export async function ownedCounts(
	model: typeof InventoryItemModel | typeof CollectionSlotModel,
	userId: Id,
	itemIds?: ObjectId[],
	/** Counts only the copies that also match this. */
	only: Record<string, unknown> = {}
): Promise<Map<string, number>> {
	const match: Record<string, unknown> = { ...only, userId: oid(userId) };
	if (itemIds) {
		match.itemId = { $in: itemIds };
	}
	// An old stack is several copies in one row (./old-stack.ts). A slot of the
	// collection book is always one: counted from the index alone.
	const units =
		model === InventoryItemModel ? { $ifNull: ["$quantity", 1] } : 1;
	const rows = await (model as typeof InventoryItemModel).aggregate<{
		_id: ObjectId;
		n: number;
	}>([{ $match: match }, { $group: { _id: "$itemId", n: { $sum: units } } }]);
	return new Map(rows.map((r) => [String(r._id), r.n]));
}
