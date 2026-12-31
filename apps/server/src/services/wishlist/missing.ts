// What a player misses in the collection book (#4987): items the book has a
// place for, that are neither in it nor in the inventory. A present someone
// else wrapped still counts as missing for the viewer, so it stays a surprise.
import { CollectionSlotModel, mongoose } from "@hype/db";

import { storeCatalog } from "../inventory/catalog-cache";
import { bookItemIds } from "../inventory/collection-sections";
import { ownedCounts } from "../inventory/owned-counts";
import { copiesNow } from "../inventory/ownership-counts";

/** The missing items of `userId`, as the viewer may know them. */
export async function missingInBook(
	userId: mongoose.Types.ObjectId,
	viewerId: string
): Promise<Set<string>> {
	const [catalog, inBook, inInventory] = await Promise.all([
		storeCatalog(),
		ownedCounts(CollectionSlotModel, userId),
		copiesNow(userId, new mongoose.Types.ObjectId(viewerId)),
	]);
	return new Set(
		[...bookItemIds(catalog)].filter(
			(id) => !(inBook.has(id) || inInventory.has(id))
		)
	);
}
