// Taking back the item copies of a refunded order (./polar-refund.ts). The
// order keeps the ids of the rows it gave, but a copy that was listed on the
// Marketplace and taken off again is a new row with the same serial. So a copy
// that is not found by its row is looked up by its serial, which never changes.
import {
	InventoryItemModel,
	ItemHistoryModel,
	MarketListingModel,
} from "@hype/db";

import { endCopies, moveFromMarket, pruneLoadout } from "../inventory";
import type { ListingLean } from "../market/listing-views";
import type { ClientSession, ObjectId } from "./types";

interface GrantedCopy {
	itemId: ObjectId;
	rowId: ObjectId;
	serial: number;
}

/** Take the buyer's own active listing of this copy down, if there is one. */
async function closeListingOf(
	userId: ObjectId,
	{ itemId, serial }: GrantedCopy,
	session: ClientSession
): Promise<void> {
	const listing = await MarketListingModel.findOneAndUpdate(
		{ itemId, sellerId: userId, "snapshot.serial": serial, status: "active" },
		{ $set: { closedAt: new Date(), status: "removed" } },
		{ returnDocument: "before", session }
	).lean<ListingLean>();
	if (listing) {
		await moveFromMarket(
			listing,
			{ steamId: listing.sellerSteamId ?? null, userId },
			"unlisted",
			session
		);
	}
}

/**
 * Remove the copies an order gave (`ids`, their first rows) that the buyer
 * still has, in the inventory or listed on the Marketplace. Returns the ids of
 * the ones that are gone: used, sold, traded or held by something else.
 */
export async function endOrderCopies(
	{ _id, userId }: { _id: ObjectId; userId: ObjectId },
	ids: readonly string[],
	session: ClientSession
): Promise<string[]> {
	const end = {
		event: "destroyed",
		ref: { id: _id, type: "PaymentOrder" },
		via: "refund",
	} as const;
	// Through the item gateway: each removed copy gets its history entry.
	const ended = new Set(
		(await endCopies(userId, ids, end, session)).map(String)
	);
	const moved = ids.filter((id) => !ended.has(id));
	const granted = moved.length
		? await ItemHistoryModel.find(
				{ event: "created", rowId: { $in: moved }, userIds: userId },
				{ itemId: 1, rowId: 1, serial: 1 },
				{ session }
			).lean<GrantedCopy[]>()
		: [];
	for (const copy of granted) {
		// biome-ignore lint/performance/noAwaitInLoops: writes share one transaction session
		await closeListingOf(userId, copy, session);
		const row = await InventoryItemModel.findOne(
			{ itemId: copy.itemId, serial: copy.serial, userId },
			{ _id: 1 },
			{ session }
		).lean<{ _id: ObjectId }>();
		if (row && (await endCopies(userId, [row._id], end, session)).length) {
			ended.add(String(copy.rowId));
		}
	}
	if (ended.size) {
		await pruneLoadout(userId, { session });
	}
	return ids.filter((id) => !ended.has(id));
}
