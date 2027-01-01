// How many units a cart holds.
import { CartItemModel, StoreItemModel } from "@hype/db";
import { ambientSession } from "@hype/db/lib/tx";
import type { soldInShopFilter } from "./items";
import type { Id } from "./purchase";
import type { ClientSession, ObjectId } from "./types";

/**
 * The units in the cart of items that `sold` lets through. What left the shop
 * keeps its rows, but the cart page does not show them, so they count nowhere
 * (#6749).
 */
export async function unitsInCart(
	userId: Id,
	sold: typeof soldInShopFilter,
	session?: ClientSession
): Promise<number> {
	// Never a bare null: that reads outside the transaction of a game event.
	const within = session ?? ambientSession();
	const inCart = await CartItemModel.distinct("itemId", { userId }).session(
		within
	);
	if (inCart.length === 0) {
		return 0;
	}
	const known = await StoreItemModel.find({ ...sold, _id: { $in: inCart } })
		.select("_id")
		.session(within)
		.lean<{ _id: ObjectId }[]>();
	return CartItemModel.countDocuments({
		itemId: { $in: known.map(({ _id }) => _id) },
		userId,
	}).session(within);
}
