// Where an item is on the site (#1619): the links of the item popover and the
// item window. One read per item a player points at, so it asks for this one
// item only; the shop and market rules are the ones those pages use.
import type { ItemPlaces } from "@hype/contracts/item-places";
import {
	CollectionSlotModel,
	InventoryItemModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";

import { itemRefFilter, type StoreItemLean } from "../commerce/items";
import { catalogHowToGet } from "../item-catalog";
import { shopPlace } from "../item-catalog/item-ways";
import { isCatalogItem } from "../item-catalog/list";
import { type MoveFlags, marketBlockReason } from "../market/tradable";
import { storeCatalog } from "./catalog-cache";
import { COLLECTION_REWARDS } from "./collection-data";
import { slottingPaid } from "./collection-paid";
import { bookItemIds } from "./collection-sections";
import { oid } from "./owned-counts";
import { listedByItem } from "./staff-items/facts";
import { unusualCopiesOf } from "./unusual-stacks";

type ObjectId = mongoose.Types.ObjectId;

const SERIAL_RE = /^\d{1,12}$/;

/**
 * The asked copy, when it is the viewer's copy of this item. A present is left
 * out: its link would tell what is inside, and it must be unwrapped before it
 * can go in the book.
 */
async function ownCopy(
	userId: ObjectId,
	itemId: ObjectId,
	copy: string | undefined
): Promise<{ _id: ObjectId; serial?: number | null } | null> {
	if (!copy) {
		return null;
	}
	const key = SERIAL_RE.test(copy)
		? { serial: Number(copy) }
		: { _id: oid(copy) };
	const row = await InventoryItemModel.findOne(
		{ ...key, itemId, userId },
		{ _id: 1, serial: 1, wrap: 1 }
	).lean();
	return row && !row.wrap ? row : null;
}

/** The viewer's own part: their copies and their collection book. */
async function ownPlaces(
	userId: ObjectId,
	item: StoreItemLean,
	copy: string | undefined
): Promise<Pick<ItemPlaces, "book" | "owned" | "unusual">> {
	const [copies, slotted, catalog, own, unusual] = await Promise.all([
		// A present someone else wrapped is not counted: it is still a secret.
		InventoryItemModel.countDocuments({
			itemId: item._id,
			userId,
			"wrap.by": { $in: [null, userId] },
		}),
		CollectionSlotModel.exists({ itemId: item._id, userId }),
		storeCatalog([String(item._id)]),
		ownCopy(userId, item._id, copy),
		unusualCopiesOf(userId, item._id, userId),
	]);
	const owned = {
		owned: copies,
		...(unusual.length > 0 ? { unusual } : {}),
	};
	const collected = slotted !== null;
	if (!(collected || bookItemIds(catalog).has(String(item._id)))) {
		return { book: null, ...owned };
	}
	const asked = { itemId: item._id, serial: own?.serial };
	const paid = await slottingPaid(userId, [asked]);
	return {
		book: {
			collected,
			copyId: own && !collected ? String(own._id) : null,
			xp: paid(asked) ? 0 : (COLLECTION_REWARDS[item.quality ?? ""] ?? 0),
		},
		...owned,
	};
}

/**
 * Every place of the item for this viewer (null: signed out). `ref` is an item
 * id or its legacy number, `copy` a serial or an inventory id. Null when the
 * item does not exist.
 */
export async function itemPlaces(
	ref: string,
	viewerId: ObjectId | null,
	copy?: string
): Promise<ItemPlaces | null> {
	const item = await StoreItemModel.findOne(itemRefFilter(ref), {
		currency: 1,
		currencyPrice: 1,
		function: 1,
		isMarketable: 1,
		limitSold: 1,
		name: 1,
		price: 1,
		quality: 1,
		retiredAt: 1,
		saleEndsAt: 1,
		saleStartsAt: 1,
		shopLimit: 1,
		type: 1,
	}).lean<StoreItemLean & MoveFlags>();
	if (!item) {
		return null;
	}
	const itemId = String(item._id);
	const [listed, own] = await Promise.all([
		marketBlockReason(item) ? null : listedByItem([item._id]),
		viewerId ? ownPlaces(viewerId, item, copy) : { book: null, owned: 0 },
	]);
	const market = listed?.get(itemId);
	return {
		...own,
		howToGet: isCatalogItem(item)
			? await catalogHowToGet(itemId, market)
			: null,
		itemId,
		market: listed
			? { listed: market?.n ?? 0, lowest: market?.lowest ?? null }
			: null,
		shop: shopPlace(item),
	};
}
