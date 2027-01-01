// A friend's collection book (#4987): the missing items the viewer has a spare
// copy of or the shop sells. The page has the book already, so only the ids go
// out. For friends only, and never past a private profile or inventory.
import type { BookGaps } from "@hype/contracts/wishlist";
import {
	CheatCodeLockModel,
	CollectionSlotModel,
	InventoryItemModel,
	type mongoose,
	ProfileModel,
} from "@hype/db";

import { storeCatalog } from "../inventory/catalog-cache";
import { bookItemIds } from "../inventory/collection-sections";
import { areFriends } from "../social/friends";
import { loadWishlistOwner, type WishlistOwner } from "./audience";
import { oid, shopPrices } from "./list";
import { missingInBook } from "./missing";
import type { OfferSettings } from "./offers";
import { friendTakes, mineFor, spareOf } from "./spare";

type ObjectId = mongoose.Types.ObjectId;
type ClientSession = mongoose.ClientSession;

/** Whether the viewer is a friend who may see the book. */
export async function seesBook(
	owner: WishlistOwner,
	viewerId: string
): Promise<boolean> {
	return (
		!(owner.settings?.privateProfile || owner.settings?.privateInventory) &&
		(await areFriends(owner.userId, oid(viewerId)))
	);
}

/**
 * Inside the payment: whether the item still fills an empty place. Two friends
 * write the same lock row first, so one of them retries and sees the other's
 * gift. A present the viewer did not wrap does not fill it, as in the list
 * (./missing.ts): a refusal would tell what is inside.
 */
export async function stillMissing(
	userId: ObjectId,
	itemId: ObjectId,
	viewerId: string,
	session: ClientSession
): Promise<boolean> {
	if (!bookItemIds(await storeCatalog()).has(String(itemId))) {
		return false;
	}
	await CheatCodeLockModel.updateOne(
		{ key: `book-gift:${String(userId)}:${String(itemId)}` },
		{ $inc: { n: 1 } },
		{ session, upsert: true }
	);
	const where = { itemId, userId };
	const copy = await InventoryItemModel.exists({
		...where,
		"wrap.by": { $in: [null, oid(viewerId)] },
	}).session(session);
	const slot = await CollectionSlotModel.exists(where).session(session);
	return !(copy || slot);
}

/** GET /wishlist/players/:steamId/gaps: spare copies first, then the shop. */
export async function bookGapsOf(
	steamId: string,
	viewerId: string
): Promise<BookGaps> {
	const owner = await loadWishlistOwner({ steamId });
	const playerId = String(owner.userId);
	if (!(await seesBook(owner, viewerId))) {
		return { gaps: [], playerId };
	}
	const ids = [...(await missingInBook(owner.userId, viewerId))].map(oid);
	const [shop, spare, profile] = await Promise.all([
		shopPrices(ids),
		spareOf(viewerId, ids),
		ProfileModel.findOne(
			{ userId: owner.userId },
			{
				"settings.openGifts": 1,
				"settings.privateInventory": 1,
				"settings.privateProfile": 1,
				"settings.tradeOffersTitan": 1,
			}
		).lean<{ settings?: OfferSettings | null }>(),
	]);
	const takes = friendTakes(profile?.settings);
	const gaps = ids.map(String).flatMap((itemId) => {
		const mine = mineFor(spare.get(itemId), takes);
		const price = shop.get(itemId) ?? null;
		return mine || price ? [{ itemId, mine, shop: price }] : [];
	});
	return {
		gaps: gaps.sort(
			(a, b) => Number(b.mine !== null) - Number(a.mine !== null)
		),
		playerId,
	};
}
