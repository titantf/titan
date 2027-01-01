// Buying an item off somebody's wishlist, or one a friend misses in the
// collection book (#4987): the shop's own purchase at today's price, delivered
// to that player. No discount, no reward. The item leaves the list in the
// transaction that pays, so when two friends buy it at the same moment the
// second one is told and pays nothing.
import type { WishGiftBody } from "@hype/contracts/wishlist";
import { StoreFavouriteModel } from "@hype/db";

import { assertShownPrice, CommerceError } from "../commerce/errors";
import {
	cleanItemName,
	getStoreItem,
	isSoldInShop,
	shopPriceOf,
} from "../commerce/items";
import {
	executePurchase,
	type PurchaseResult,
	purchaseFingerprint,
	purchaseOnce,
} from "../commerce/purchase";
import { withArticle } from "../commerce/shop";
import { getProfileByUserId } from "../commerce/users";
import type { Viewer } from "../social/viewer";
import { assertCanView, loadWishlistOwner } from "./audience";
import { seesBook, stillMissing } from "./gaps";

/** POST /wishlist/players/:steamId/gifts: one press is one gift. */
export async function giftWish(
	viewer: Viewer,
	steamId: string,
	{ currency: shownCurrency, expectedPrice, itemId, offFeed }: WishGiftBody,
	requestId: string
): Promise<PurchaseResult> {
	const owner = await loadWishlistOwner({ steamId });
	const recipientId = String(owner.userId);
	const req = {
		fingerprint: purchaseFingerprint({
			items: [itemId],
			kind: "item",
			recipientId,
		}),
		requestId,
	};
	return purchaseOnce(viewer.id, req, async () => {
		if (recipientId === viewer.id) {
			throw new CommerceError(
				400,
				"OWN_WISHLIST",
				"This is your own wishlist. Buy the item in the shop."
			);
		}
		const forBook = await seesBook(owner, viewer.id);
		if (!forBook) {
			await assertCanView(owner, viewer);
		}
		const [buyer, item, recipient] = await Promise.all([
			getProfileByUserId(viewer.id),
			getStoreItem(itemId),
			getProfileByUserId(recipientId),
		]);
		if (!isSoldInShop(item)) {
			throw new CommerceError(
				400,
				"NOT_PURCHASABLE",
				"The shop does not sell this item"
			);
		}
		const { currency, price } = shopPriceOf(item);
		assertShownPrice(price, expectedPrice, currency, shownCurrency);
		const gift = [item.quality, cleanItemName(item.name)]
			.filter(Boolean)
			.join(" ");
		let place = "wishlist";
		return executePurchase(buyer, req, {
			currency,
			giftNotice: () => ({
				message: `${buyer.name ?? "Someone"} has gifted you ${withArticle(gift)} ${place === "wishlist" ? "from your wishlist" : "you miss in your collection book"}.`,
				payload: { from: String(buyer.userId), itemId: String(item._id) },
				title: "New Gift",
				type: "shop.gift.item",
			}),
			kind: "item",
			lines: [{ currency, item, price }],
			offFeed,
			prepare: async (session) => {
				const { deletedCount } = await StoreFavouriteModel.deleteOne(
					{ itemId: item._id, userId: recipient.userId },
					{ session }
				);
				place = deletedCount > 0 ? "wishlist" : "book";
				if (
					deletedCount === 0 &&
					!(
						forBook &&
						(await stillMissing(recipient.userId, item._id, viewer.id, session))
					)
				) {
					throw new CommerceError(
						409,
						"WISH_GONE",
						`${recipient.name ?? "This player"} just got this item or took it off the list. Nothing was charged.`
					);
				}
			},
			reason: "shop.gift.item",
			recipient,
		});
	});
}
