// Which copies of a target a set may take. Plain copies are rows of the base
// definition that are not favourited, minus one copy kept for an equipped
// slot. Favourites and that kept copy are "protected": taken only when the
// player picked them (`includeProtected`). Rarity variants are other
// definitions, so they are never counted or taken.
import { InventoryItemModel, LoadoutSlotModel } from "@hype/db";

import type { ClientSession, Id, Owner } from "../inventory/items";

/** One row is one copy; stacked rows (quantity above 1) are not copies. */
const SINGLE_COPY = { quantity: { $in: [1, null] } };

export interface CopyCounts {
	/** Plain copies ("Add all" takes these). */
	eligible: number;
	/** Favourites and the copy kept for an equipped slot. */
	protectedCopies: number;
}

async function ownedState(owner: Owner, itemId: Id, session?: ClientSession) {
	const base = { itemId, userId: owner.userId, ...SINGLE_COPY };
	// Sequential: operations on one transaction session must not overlap.
	const total = await InventoryItemModel.countDocuments(base, { session });
	const favourites = await InventoryItemModel.countDocuments(
		{ ...base, favourite: true },
		{ session }
	);
	const equipped = await LoadoutSlotModel.exists({
		itemId,
		userId: owner.userId,
	}).session(session ?? null);
	const plain = total - favourites;
	const kept = equipped && plain > 0 ? 1 : 0;
	return { kept, plain, total };
}

/** How many copies of `itemId` the owner can pour in, plain and protected. */
export async function countCopies(
	owner: Owner,
	itemId: Id,
	session?: ClientSession
): Promise<CopyCounts> {
	const { kept, plain, total } = await ownedState(owner, itemId, session);
	return { eligible: plain - kept, protectedCopies: total - (plain - kept) };
}

/**
 * Up to `count` row ids to pour in: oldest plain copies first, then (only
 * with `includeProtected`) the kept equipped copy and favourites.
 */
export async function pickCopies(
	owner: Owner,
	itemId: Id,
	count: number,
	includeProtected: boolean,
	session: ClientSession
): Promise<Id[]> {
	const base = { itemId, userId: owner.userId, ...SINGLE_COPY };
	if (includeProtected) {
		const rows = await InventoryItemModel.find(base, { _id: 1 }, { session })
			.sort({ favourite: 1, _id: 1 })
			.limit(count)
			.lean();
		return rows.map((r) => r._id);
	}
	const { kept, plain } = await ownedState(owner, itemId, session);
	const take = Math.min(count, plain - kept);
	if (take <= 0) {
		return [];
	}
	const rows = await InventoryItemModel.find(
		{ ...base, favourite: { $ne: true } },
		{ _id: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.limit(take)
		.lean();
	return rows.map((r) => r._id);
}
