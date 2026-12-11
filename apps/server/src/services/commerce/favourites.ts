// Favourite shop items (owner seq 2117): a player stars shop items to find
// them again. One row per player and item (unique index), so starring twice
// is a no-op and a star never duplicates. Only items sold in the shop can be
// starred; a starred item that leaves the shop stays starred but is not
// listed until it comes back.
import { MAX_STORE_FAVOURITES } from "@hype/contracts/commerce";
import { mongoose, StoreFavouriteModel, StoreItemModel } from "@hype/db";

import { CommerceError, isDuplicateKey } from "./errors";
import type { StoreItemLean } from "./items";
import {
	getStoreItem,
	isShopItem,
	itemRefFilter,
	serializeItem,
	shopCatalogFilter,
} from "./items";
import type { ObjectId } from "./types";

type Id = string | ObjectId;
const oid = (id: Id) =>
	typeof id === "string" ? new mongoose.Types.ObjectId(id) : id;

/** The player's stars, newest first, with the starred items still in the shop. */
export async function listStoreFavourites(userId: Id) {
	const rows = await StoreFavouriteModel.find(
		{ userId: oid(userId) },
		{ itemId: 1 }
	)
		.sort({ createdAt: -1, _id: -1 })
		.limit(MAX_STORE_FAVOURITES)
		.lean();
	const itemIds = rows.map((r) => String(r.itemId));
	const items = itemIds.length
		? await StoreItemModel.find({
				...shopCatalogFilter,
				_id: { $in: rows.map((r) => r.itemId) },
			}).lean<StoreItemLean[]>()
		: [];
	const byId = new Map(items.map((i) => [String(i._id), i]));
	return {
		itemIds,
		items: itemIds
			.map((id) => byId.get(id))
			.filter((i): i is StoreItemLean => Boolean(i))
			.map(serializeItem),
		max: MAX_STORE_FAVOURITES,
	};
}

/** Star a shop item. Idempotent; refuses items not sold in the shop. */
export async function addStoreFavourite(userId: Id, ref: string) {
	const item = await getStoreItem(ref);
	if (!isShopItem(item)) {
		throw new CommerceError(
			404,
			"ITEM_NOT_IN_SHOP",
			"Only items sold in the shop can be favourited"
		);
	}
	const owner = oid(userId);
	const filter = { itemId: item._id, userId: owner };
	if (!(await StoreFavouriteModel.exists(filter))) {
		// Soft cap: two parallel stars at the limit can pass it by one each.
		const count = await StoreFavouriteModel.countDocuments({ userId: owner });
		if (count >= MAX_STORE_FAVOURITES) {
			throw new CommerceError(
				409,
				"FAVOURITES_FULL",
				`You can favourite up to ${MAX_STORE_FAVOURITES} shop items. Remove one first.`
			);
		}
		try {
			await StoreFavouriteModel.updateOne(
				filter,
				{ $setOnInsert: filter },
				{ upsert: true }
			);
		} catch (err) {
			// A parallel star of the same item won the upsert: same outcome.
			if (!isDuplicateKey(err)) {
				throw err;
			}
		}
	}
	return { favourite: true, itemId: String(item._id) };
}

/** Remove a star (also for items no longer in the shop). Idempotent. */
export async function removeStoreFavourite(userId: Id, ref: string) {
	const item = await StoreItemModel.findOne(itemRefFilter(ref), {
		_id: 1,
	}).lean();
	if (!item) {
		throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
	}
	await StoreFavouriteModel.deleteOne({
		itemId: item._id,
		userId: oid(userId),
	});
	return { favourite: false, itemId: String(item._id) };
}
