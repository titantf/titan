// Which copy "Sell" on an item's page offers (#1525): the rules of a listing
// (./listings.ts) as a read. A copy that is listed or in a game has left the
// inventory, so it is never found here.
import { InventoryItemModel } from "@hype/db";

import { NOT_BROKEN } from "../inventory/broken";
import { plainCopiesFirst } from "../inventory/plain-copies";
import { NOT_WRAPPED } from "../inventory/wrapped";
import type { ObjectId } from "./common";
import {
	askBlockReason,
	marketBlockReason,
	type TradableDef,
} from "./tradable";

interface SellableCopy {
	_id: ObjectId;
	heldUntil?: Date | null;
	shiny?: boolean | null;
	unusual?: number | null;
}

/**
 * The newest copy of `def` that `userId` can list, or null. An Unusual one
 * (#1724) only when there is no plain copy. Never a pet (#1608): its owner
 * picks the one to sell in the inventory, where they see which it is. One on
 * hold only when no other copy like it is free (#4274).
 */
export async function sellableCopyId(
	def: TradableDef & { _id: ObjectId },
	userId: ObjectId
): Promise<string | null> {
	if (marketBlockReason(def) || askBlockReason(def)) {
		return null;
	}
	const mine = {
		...NOT_BROKEN,
		...NOT_WRAPPED,
		favourite: { $ne: true },
		itemId: def._id,
		userId,
	};
	const [copy] = await plainCopiesFirst<SellableCopy>(
		mine,
		{ heldUntil: 1, shiny: 1, unusual: 1 },
		{ limit: 1, newest: true }
	);
	if (!copy) {
		return null;
	}
	const now = new Date();
	if (!copy.heldUntil || copy.heldUntil <= now) {
		return String(copy._id);
	}
	const free = await InventoryItemModel.findOne(
		{
			...mine,
			heldUntil: { $not: { $gt: now } },
			shiny: copy.shiny ? true : { $ne: true },
			unusual: copy.unusual ? { $gt: 0 } : null,
		},
		{ _id: 1 }
	)
		.sort({ _id: -1 })
		.lean();
	return String((free ?? copy)._id);
}
