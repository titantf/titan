// How many copies of each item the signed-in player owns (#1425): one read for
// every "You own 3" on the shop, gift shop and Supply Store pages.
import type { OwnedItems } from "@hype/contracts/commerce";
import { InventoryItemModel } from "@hype/db";

import { oid, ownedCounts } from "./queries";

/**
 * Counts for the player themself only. A present that someone else wrapped
 * (#1351) is left out: a count would tell what is inside.
 */
export async function myOwnedItems(userId: string): Promise<OwnedItems> {
	const known = { "wrap.by": { $in: [null, oid(userId)] } };
	const counts = await ownedCounts(
		InventoryItemModel,
		userId,
		undefined,
		known
	);
	return { counts: Object.fromEntries(counts) };
}
