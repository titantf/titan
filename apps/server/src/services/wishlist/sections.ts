// "Add missing to wishlist" on a section of the collection book (#4987): the
// items of the section the player has neither in the book nor in the
// inventory. As many as fit; the answer says how many did not.
import { WISHLIST_MAX, type WishSectionResult } from "@hype/contracts/wishlist";
import { CollectionSlotModel, StoreFavouriteModel } from "@hype/db";

import { CommerceError, isDuplicateKey } from "../commerce/errors";
import { storeCatalog } from "../inventory/catalog-cache";
import {
	COLLECTION_SECTIONS,
	sectionMembers,
} from "../inventory/collection-sections";
import { ownedCounts } from "../inventory/owned-counts";
import { copiesNow } from "../inventory/ownership-counts";
import { catalogItemsOf } from "../item-catalog";
import { settleAudience } from "./audience";
import { oid, wishIds } from "./list";

/** Add what is missing of a section. A second press adds nothing twice. */
export async function wishSection(
	user: string,
	key: string
): Promise<WishSectionResult> {
	const place = COLLECTION_SECTIONS.findIndex((one) => one.key === key);
	if (place === -1) {
		throw new CommerceError(
			404,
			"SECTION_NOT_FOUND",
			"The collection book has no such section."
		);
	}
	const userId = oid(user);
	const members = (sectionMembers(await storeCatalog())[place] ?? []).map(
		(def) => def.itemId
	);
	const [inBook, inInventory, { ids: wished }, shown] = await Promise.all([
		ownedCounts(CollectionSlotModel, userId, members.map(oid)),
		copiesNow(userId, userId),
		wishIds(user),
		catalogItemsOf(new Set(members)),
		settleAudience(userId),
	]);
	const there = new Set(wished);
	const missing = members.filter(
		(id) =>
			shown.has(id) && !(there.has(id) || inBook.has(id) || inInventory.has(id))
	);
	// The newest row is on top, so the last one saved is the first of the section.
	const fits = missing
		.slice(0, Math.max(0, WISHLIST_MAX - there.size))
		.reverse();
	if (fits.length > 0) {
		try {
			await StoreFavouriteModel.bulkWrite(
				fits.map((id) => {
					const row = { itemId: oid(id), userId };
					return {
						updateOne: {
							filter: row,
							update: { $setOnInsert: row },
							upsert: true,
						},
					};
				}),
				{ ordered: false }
			);
		} catch (error) {
			// The same press came twice: the other one saved those rows.
			if (!isDuplicateKey(error)) {
				throw error;
			}
		}
	}
	return { added: fits.length, left: missing.length - fits.length };
}
