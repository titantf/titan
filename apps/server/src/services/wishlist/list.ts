// A player's wishlist (#4987): the items, their notes and their order. One row
// per player and item (unique index) in the collection of the old shop
// favourites, so no heart was moved and none can be lost. Any item of the
// catalog can be on it; an item that leaves the catalog keeps its row and is
// listed again when it is back.
import {
	type OwnWishlist,
	WISH_NOTE_MAX,
	WISHLIST_MAX,
	type Wish,
	type WishIds,
	type WishResult,
} from "@hype/contracts/wishlist";
import { mongoose, StoreFavouriteModel, StoreItemModel } from "@hype/db";

import { cleanNote } from "../../lib/sanitize";
import { CommerceError, isDuplicateKey } from "../commerce/errors";
import { type StoreItemLean, serializeItem } from "../commerce/items";
import { inShopFilter } from "../commerce/sale-window";
import { ownBookOf } from "../inventory/collection-sections";
import { listedByItem } from "../inventory/staff-items/facts";
import { catalogHowToGet, catalogItemsOf } from "../item-catalog";
import { loadWishlistOwner, ownAudience, settleAudience } from "./audience";

type ObjectId = mongoose.Types.ObjectId;

export const oid = (id: string | ObjectId): ObjectId =>
	new mongoose.Types.ObjectId(String(id));

export interface WishRow {
	createdAt: Date;
	itemId: ObjectId;
	note?: string | null;
}

/** The rows from top to bottom: new ones first, then the player's own order. */
export const wishRows = (userId: ObjectId): Promise<WishRow[]> =>
	StoreFavouriteModel.find({ userId }, { createdAt: 1, itemId: 1, note: 1 })
		.sort({ position: 1, createdAt: -1, _id: -1 })
		.limit(WISHLIST_MAX)
		.lean<WishRow[]>()
		.exec();

/** What the shop asks now for the items of `ids` it sells. */
export async function shopPrices(
	ids: readonly ObjectId[]
): Promise<Map<string, NonNullable<Wish["shop"]>>> {
	const docs = await StoreItemModel.find({
		...inShopFilter(),
		_id: { $in: [...ids] },
	}).lean<StoreItemLean[]>();
	return new Map(
		docs.map(serializeItem).map((item) => [
			item.id,
			{
				currency: item.currency ?? "credits",
				price: item.price,
				sale: item.sale,
				salePrice: item.salePrice,
				...(item.saleRules ? { saleRules: item.saleRules } : {}),
			},
		])
	);
}

/** Whether an item fills an empty place in the book of `userId`. */
async function bookGaps(
	userId: ObjectId | null
): Promise<(itemId: string) => boolean> {
	if (!userId) {
		return () => false;
	}
	const { collected, holds } = await ownBookOf(userId);
	return (itemId) => holds.has(itemId) && !collected.has(itemId);
}

/**
 * The rows with their items, prices and how to get them. `bookOf` is the
 * player whose empty places in the book are marked, null for none.
 */
export async function wishesOf(
	rows: readonly WishRow[],
	bookOf: ObjectId | null
): Promise<Wish[]> {
	if (rows.length === 0) {
		return [];
	}
	const ids = rows.map((row) => row.itemId);
	const [items, shop, listed, fills] = await Promise.all([
		catalogItemsOf(new Set(ids.map(String))),
		shopPrices(ids),
		listedByItem(ids),
		bookGaps(bookOf),
	]);
	const wishes = await Promise.all(
		rows.map(async (row): Promise<Wish | null> => {
			const id = String(row.itemId);
			const item = items.get(id);
			if (!item) {
				return null;
			}
			return {
				addedAt: row.createdAt.toISOString(),
				fillsBook: fills(id),
				howToGet: await catalogHowToGet(id, listed.get(id)),
				item: {
					...(item.colouredName ? { colouredName: item.colouredName } : {}),
					effect: item.effect,
					id,
					image: item.image,
					name: item.name,
					quality: item.quality,
					slug: item.slug,
					type: item.type,
				},
				note: row.note ?? "",
				shop: shop.get(id) ?? null,
			};
		})
	);
	return wishes.filter((wish) => wish !== null);
}

/** GET /wishlist: the player's own list. */
export async function ownWishlist(user: string): Promise<OwnWishlist> {
	const userId = oid(user);
	const [owner, rows] = await Promise.all([
		loadWishlistOwner({ userId }),
		wishRows(userId),
	]);
	return {
		...ownAudience(owner, rows.length > 0),
		items: await wishesOf(rows, userId),
		max: WISHLIST_MAX,
	};
}

/** GET /wishlist/ids: for the hearts on every item card. */
export async function wishIds(user: string): Promise<WishIds> {
	const rows = await wishRows(oid(user));
	return { ids: rows.map((row) => String(row.itemId)), max: WISHLIST_MAX };
}

/** Put an item on the list. Doing it twice changes nothing. */
export async function addWish(
	user: string,
	itemId: string
): Promise<WishResult> {
	if (!(await catalogItemsOf(new Set([itemId]))).has(itemId)) {
		throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
	}
	const userId = oid(user);
	const row = { itemId: oid(itemId), userId };
	const [there, count] = await Promise.all([
		StoreFavouriteModel.exists(row),
		StoreFavouriteModel.countDocuments({ userId }),
		settleAudience(userId),
	]);
	if (!there) {
		// Two items at the same moment can pass the limit by one.
		if (count >= WISHLIST_MAX) {
			throw new CommerceError(
				409,
				"WISHLIST_FULL",
				`Your wishlist holds up to ${WISHLIST_MAX} items. Remove one first.`
			);
		}
		try {
			await StoreFavouriteModel.updateOne(
				row,
				{ $setOnInsert: row },
				{ upsert: true }
			);
		} catch (error) {
			// The same press came twice and the other one was first.
			if (!isDuplicateKey(error)) {
				throw error;
			}
		}
	}
	return { itemId, wished: true };
}

/** Take an item off the list, also one the catalog does not show any more. */
export async function removeWish(
	user: string,
	itemId: string
): Promise<WishResult> {
	const userId = oid(user);
	await settleAudience(userId);
	await StoreFavouriteModel.deleteOne({ itemId: oid(itemId), userId });
	return { itemId, wished: false };
}

/** Save the note of an item. One that just left the list stays off it. */
export async function noteWish(
	user: string,
	itemId: string,
	note: string
): Promise<WishResult> {
	const text = cleanNote(note, WISH_NOTE_MAX);
	const { matchedCount } = await StoreFavouriteModel.updateOne(
		{ itemId: oid(itemId), userId: oid(user) },
		text ? { $set: { note: text } } : { $unset: { note: 1 } }
	);
	if (matchedCount === 0) {
		throw new CommerceError(
			404,
			"WISH_NOT_FOUND",
			"This item is not on your wishlist any more."
		);
	}
	return { itemId, wished: true };
}

/** Save the order. An item the page did not know of yet stays on top. */
export async function orderWishes(
	user: string,
	itemIds: readonly string[]
): Promise<WishIds> {
	const userId = oid(user);
	const ids = [...new Set(itemIds)];
	if (ids.length > 0) {
		await StoreFavouriteModel.bulkWrite(
			ids.map((id, position) => ({
				updateOne: {
					filter: { itemId: oid(id), userId },
					update: { $set: { position } },
				},
			})),
			{ ordered: false }
		);
	}
	return wishIds(user);
}
