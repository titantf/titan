// Single-item purchases: buy-now from the shop (buy_item.php), gift shop
// (buy_giftcard.php, buy_plus.php), EXP packs (buy_exppack.php) and cheat
// codes (gems, like EXP packs). The
// catalogue lives in ./catalog, the cart in ./cart, the shared purchase
// transaction + replay handling in ./purchase.
import { assertShownPrice, CommerceError } from "./errors";
import {
	cleanItemName,
	getStoreItem,
	isCheatCode,
	isExpPack,
	isGiftCard,
	isPlusGift,
	isShopItem,
	salePrice,
} from "./items";
import {
	executePurchase,
	type Id,
	type PurchaseResult,
	purchaseFingerprint,
	purchaseOnce,
} from "./purchase";
import { getProfileByUserId, getRecipient } from "./users";

/**
 * buy_item.php: buy one shop item with credits at the sale price. Refused
 * (409 PRICE_CHANGED) when that is more than `expectedPrice`.
 */
export function buyItem(
	userId: Id,
	itemRef: string,
	requestId: string,
	expectedPrice?: number
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({ items: [itemRef], kind: "item" }),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		if (!isShopItem(item)) {
			throw new CommerceError(
				400,
				"NOT_PURCHASABLE",
				"This item is not purchasable"
			);
		}
		const price = salePrice(item.price ?? 0, item.sale);
		assertShownPrice(price, expectedPrice);
		return executePurchase(buyer, req, {
			currency: "credits",
			kind: "item",
			lines: [{ item, price }],
			reason: "shop.purchase",
			recipient: null,
		});
	});
}

function giftPurchase(
	kind: "giftcard" | "plus",
	userId: Id,
	itemRef: string,
	recipientId: string,
	requestId: string,
	offFeed: boolean
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({ items: [itemRef], kind, recipientId }),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		const ok = kind === "plus" ? isPlusGift(item) : isGiftCard(item);
		if (!ok) {
			throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
		}
		const recipient = await getRecipient(recipientId);
		const article = kind === "plus" ? "a" : "an";
		return executePurchase(buyer, req, {
			currency: kind === "plus" ? "gems" : "credits",
			kind,
			// Legacy charges the base price for gifts (sale ignored).
			lines: [{ item, price: item.price ?? 0 }],
			offFeed,
			giftNotice: () => ({
				message: `${buyer.name ?? "Someone"} has gifted you ${article} ${item.quality ?? ""} ${cleanItemName(item.name)}.`,
				payload: { from: String(buyer.userId), itemId: String(item._id) },
				title: "New Gift",
				type: kind === "plus" ? "shop.gift.plus" : "shop.gift.giftcard",
			}),
			reason: kind === "plus" ? "shop.gift.plus" : "shop.gift.giftcard",
			recipient,
		});
	});
}

/**
 * buy_giftcard.php: gift card paid in credits, delivered to the recipient.
 * `offFeed` keeps the gift off the drops feed (#1061).
 */
export const buyGiftCard = (
	userId: Id,
	itemRef: string,
	recipientId: string,
	requestId: string,
	offFeed = false
) => giftPurchase("giftcard", userId, itemRef, recipientId, requestId, offFeed);

/** buy_plus.php: Titan+ pass paid in gems, delivered to the recipient (may be self). */
export const buyPlusGift = (
	userId: Id,
	itemRef: string,
	recipientId: string,
	requestId: string,
	offFeed = false
) => giftPurchase("plus", userId, itemRef, recipientId, requestId, offFeed);

/** Cheat code paid in gems (the `/bank` page, like EXP packs); used in game only. */
export function buyCheatCode(
	userId: Id,
	itemRef: string,
	requestId: string
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({ items: [itemRef], kind: "cheatcode" }),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		if (!isCheatCode(item)) {
			throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
		}
		return executePurchase(buyer, req, {
			currency: "gems",
			kind: "cheatcode",
			lines: [{ item, price: item.price ?? 0 }],
			reason: "shop.cheatcode",
			recipient: null,
		});
	});
}

/** buy_exppack.php: EXP pack paid in gems at the sale price (only real EXP packs; legacy allowed any item). */
export function buyExpPack(
	userId: Id,
	itemRef: string,
	requestId: string
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({ items: [itemRef], kind: "exppack" }),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		if (!isExpPack(item)) {
			throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
		}
		return executePurchase(buyer, req, {
			currency: "gems",
			kind: "exppack",
			// A shop sale discounts EXP packs too (#311).
			lines: [{ item, price: salePrice(item.price ?? 0, item.sale) }],
			reason: "shop.exppack",
			recipient: null,
		});
	});
}
