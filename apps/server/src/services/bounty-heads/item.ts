// The Bounty Head store item (#52): one definition for every head. Nothing
// sells it; a bounty claim is the only thing that gives one (./give.ts).
import {
	BOUNTY_HEAD_FUNCTION,
	BOUNTY_HEAD_ITEM_TYPE,
	BOUNTY_HEAD_LEGACY_ID,
} from "@hype/contracts/bounty-head-item";
import { type mongoose, StoreItemModel } from "@hype/db";

import {
	type CatalogItemDef,
	ensureReleasedItems,
} from "../inventory/released-items";

export const BOUNTY_HEAD_ITEM: CatalogItemDef = {
	description:
		"The head of a player whose bounty you collected, in what they wore when you took them down. It is a trophy: it stays with you and cannot be sold, traded or staked.",
	function: BOUNTY_HEAD_FUNCTION,
	image: "art/items/bounty-head.webp",
	legacyId: BOUNTY_HEAD_LEGACY_ID,
	locked: true,
	name: "Bounty Head",
	price: 0,
	quality: "Epic",
	type: BOUNTY_HEAD_ITEM_TYPE,
};

/** Adds the Bounty Head to the catalogue when it is missing (1 when added). */
export const ensureBountyHeadItem = (): Promise<number> =>
	ensureReleasedItems([BOUNTY_HEAD_ITEM]);

/**
 * The store item's id. When a claim comes before the job made the item, it is
 * made here, outside the caller's transaction; that transaction began earlier
 * and cannot see it, so the id is then read outside it too.
 */
export async function bountyHeadItemId(
	session?: mongoose.ClientSession
): Promise<mongoose.Types.ObjectId> {
	const read = (within: { session?: mongoose.ClientSession }) =>
		StoreItemModel.findOne(
			{ legacyId: BOUNTY_HEAD_LEGACY_ID },
			{ _id: 1 },
			within
		).lean<{ _id: mongoose.Types.ObjectId }>();
	let found = await read(session ? { session } : {});
	if (!found) {
		await ensureBountyHeadItem();
		found = await read({});
	}
	if (!found) {
		throw new Error("the Bounty Head store item could not be made");
	}
	return found._id;
}
