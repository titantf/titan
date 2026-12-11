// The ownership types and lookup every item module shares. They live apart
// from ./items so that ./item-text (which ./loadout and so ./items import) can
// use them without an import cycle; ./items re-exports them for its callers.
import type { mongoose, StoreItem } from "@hype/db";
import { InventoryItemModel, StoreItemModel } from "@hype/db";

import { itemNotFound } from "./errors";

type ObjectId = mongoose.Types.ObjectId;
export type ClientSession = mongoose.ClientSession;
export type Id = string | ObjectId;
export type StoreItemDoc = StoreItem & { _id: ObjectId };

export interface Owner {
	steamId: string;
	userId: Id;
}

/** Load an owned inventory row together with its item definition. */
export async function loadOwned(
	owner: Owner,
	inventoryId: Id,
	session?: ClientSession
) {
	const row = await InventoryItemModel.findOne(
		{ _id: inventoryId, userId: owner.userId },
		null,
		{ session }
	).lean();
	if (!row) {
		throw itemNotFound();
	}
	const item = await StoreItemModel.findById(row.itemId, null, {
		session,
	}).lean<StoreItemDoc>();
	if (!item) {
		throw itemNotFound();
	}
	return { item, row };
}
