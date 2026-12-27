// How many copies of each item the signed-in player owns (#1425): one read for
// every "You own 3" on the shop, gift shop and Supply Store pages.
import type { OwnedItems } from "@hype/contracts/commerce";
import { InventoryItemModel } from "@hype/db";

import { oid, ownedCounts } from "./queries";

/**
 * Counts for the player themself only. A present that someone else wrapped
 * (#1351) is left out: a count would tell what is inside.
 *
 * Every copy is counted from the index, and the presents, which have a small
 * index of their own, are taken off after it. A filter on `wrap` read all of a
 * large backpack instead (#2599). The presents come second: one that arrives
 * in between is then taken off too early, and never shown.
 */
export async function myOwnedItems(userId: string): Promise<OwnedItems> {
	const id = oid(userId);
	const counts = await ownedCounts(InventoryItemModel, id);
	const presents = await InventoryItemModel.find(
		{ userId: id, "wrap.by": { $ne: id, $type: "objectId" } },
		{ _id: 0, itemId: 1 }
	).lean();
	for (const { itemId } of presents) {
		const key = String(itemId);
		const left = (counts.get(key) ?? 0) - 1;
		if (left > 0) {
			counts.set(key, left);
		} else {
			counts.delete(key);
		}
	}
	return { counts: Object.fromEntries(counts) };
}
