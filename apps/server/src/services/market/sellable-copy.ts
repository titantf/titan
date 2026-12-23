// Which copy "Sell" on an item's page offers (#1525): the rules of a listing
// (./listings.ts) as a read. A copy that is listed or in a game has left the
// inventory, so it is never found here.
import { InventoryItemModel } from "@hype/db";

import { NOT_WRAPPED } from "../inventory/wrapped";
import { MarketError, type ObjectId } from "./common";
import { assertMarketable, type TradableDef } from "./tradable";

/** Whether the Marketplace takes this item at all. */
function isMarketable(def: TradableDef): boolean {
	try {
		assertMarketable(def);
		return true;
	} catch (error) {
		if (error instanceof MarketError) {
			return false;
		}
		throw error;
	}
}

/** The newest copy of `def` that `userId` can list, or null. */
export async function sellableCopyId(
	def: TradableDef & { _id: ObjectId },
	userId: ObjectId
): Promise<string | null> {
	if (!isMarketable(def)) {
		return null;
	}
	const copy = await InventoryItemModel.findOne(
		{ ...NOT_WRAPPED, favourite: { $ne: true }, itemId: def._id, userId },
		{ _id: 1 }
	)
		.sort({ _id: -1 })
		.lean();
	return copy ? String(copy._id) : null;
}
