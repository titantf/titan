// Single-item purchases: buy-now from the shop (buy_item.php), gift shop
// (buy_giftcard.php, buy_plus.php), EXP packs (buy_exppack.php) and cheat
// codes (gems, like EXP packs). The
// catalogue lives in ./catalog, the cart in ./cart, the shared purchase
// transaction + replay handling in ./purchase.
import { hasRole } from "@hype/auth";
import { isShownItemType } from "@hype/contracts/shop-categories";
import type { ShopCurrency } from "@hype/contracts/shop-currency";

import { assertShownPrice, CommerceError } from "./errors";
import {
	cleanItemName,
	getStoreItem,
	isCheatCode,
	isExpPack,
	isGiftCard,
	isPlusGift,
	isSoldInShop,
	type StoreItemLean,
	salePrice,
	shopPriceOf,
} from "./items";
import {
	executePurchase,
	type Id,
	type PurchaseResult,
	purchaseFingerprint,
	purchaseOnce,
} from "./purchase";
import { getProfileByUserId, getRecipient } from "./users";

/** `amount` of the same thing: one purchase line per copy. */
const copies = <T>(amount: number, one: T): T[] =>
	Array.from({ length: amount }, () => one);

/**
 * Staff buy a pet item before its release (#1608), to test the shop. For
 * everybody else, and for every other item, retired stays retired.
 */
const asSoldTo = (item: StoreItemLean, role?: string | null): StoreItemLean =>
	!isShownItemType(item.type ?? "") && hasRole(role, "mod")
		? { ...item, retiredAt: null }
		: item;

/**
 * buy_item.php: buy `amount` copies of a shop item at the sale price, or at
 * its price in gems (#233), in one transaction: all of them or none (#1823).
 * Refused (409 PRICE_CHANGED) when one costs more than
 * `expectedPrice`, or costs another currency than `shownCurrency`.
 */
export function buyItem(
	userId: Id,
	itemRef: string,
	requestId: string,
	expectedPrice?: number,
	amount = 1,
	/** The buyer's role, for what only staff can buy yet (`asSoldTo`). */
	role?: string | null,
	shownCurrency: ShopCurrency = "credits"
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({
			items: copies(amount, itemRef),
			kind: "item",
		}),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		if (!isSoldInShop(asSoldTo(item, role))) {
			throw new CommerceError(
				400,
				"NOT_PURCHASABLE",
				"This item is not purchasable"
			);
		}
		const { currency, price } = shopPriceOf(item);
		assertShownPrice(price, expectedPrice, currency, shownCurrency);
		return executePurchase(buyer, req, {
			currency,
			kind: "item",
			lines: copies(amount, { currency, item, price }),
			reason: "shop.purchase",
			recipient: null,
		});
	});
}

/** Read out with a vowel first: "Epic", "Uncommon", "$8", "$11.50", not "Unique". */
const VOWEL_START = /^(?:[aeio]|u(?!ni)|\$?(?:8|1[18](?!\d|,)))/i;

export const withArticle = (thing: string): string =>
	`${VOWEL_START.test(thing) ? "an" : "a"} ${thing}`;

function giftPurchase(
	kind: "giftcard" | "plus",
	userId: Id,
	itemRef: string,
	recipientId: string,
	requestId: string,
	offFeed: boolean,
	expectedPrice?: number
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
		const gift = [item.quality, cleanItemName(item.name)]
			.filter(Boolean)
			.join(" ");
		const currency = kind === "plus" ? "gems" : "credits";
		// Legacy charges the base price for gifts (sale ignored).
		const price = item.price ?? 0;
		assertShownPrice(price, expectedPrice, currency);
		// "Send to myself" is a plain purchase, like a cart: nobody is told of a gift.
		const toSelf = String(recipient.userId) === String(buyer.userId);
		return executePurchase(buyer, req, {
			currency,
			kind,
			lines: [{ item, price }],
			offFeed,
			giftNotice: () => ({
				message: `${buyer.name ?? "Someone"} has gifted you ${withArticle(gift)}.`,
				payload: { from: String(buyer.userId), itemId: String(item._id) },
				title: "New Gift",
				type: kind === "plus" ? "shop.gift.plus" : "shop.gift.giftcard",
			}),
			reason: kind === "plus" ? "shop.gift.plus" : "shop.gift.giftcard",
			recipient: toSelf ? null : recipient,
		});
	});
}

/**
 * buy_giftcard.php: gift card paid in credits, delivered to the recipient.
 * `offFeed` keeps the gift off the drops feed (#1061). Like every purchase
 * here it is refused (409 PRICE_CHANGED) when it costs more than
 * `expectedPrice`, the price the buyer saw (#2218).
 */
export const buyGiftCard = (
	userId: Id,
	itemRef: string,
	recipientId: string,
	requestId: string,
	offFeed = false,
	expectedPrice?: number
) =>
	giftPurchase(
		"giftcard",
		userId,
		itemRef,
		recipientId,
		requestId,
		offFeed,
		expectedPrice
	);

/** buy_plus.php: Titan+ pass paid in gems, delivered to the recipient (may be self). */
export const buyPlusGift = (
	userId: Id,
	itemRef: string,
	recipientId: string,
	requestId: string,
	offFeed = false,
	expectedPrice?: number
) =>
	giftPurchase(
		"plus",
		userId,
		itemRef,
		recipientId,
		requestId,
		offFeed,
		expectedPrice
	);

/** Cheat codes paid in gems (the `/bank` page, like EXP packs); used in game only. */
export function buyCheatCode(
	userId: Id,
	itemRef: string,
	requestId: string,
	amount = 1,
	expectedPrice?: number
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({
			items: copies(amount, itemRef),
			kind: "cheatcode",
		}),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		if (!isCheatCode(item)) {
			throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
		}
		const price = item.price ?? 0;
		assertShownPrice(price, expectedPrice, "gems");
		return executePurchase(buyer, req, {
			currency: "gems",
			kind: "cheatcode",
			lines: copies(amount, { item, price }),
			reason: "shop.cheatcode",
			recipient: null,
		});
	});
}

/** buy_exppack.php: EXP packs paid in gems at the sale price (only real EXP packs; legacy allowed any item). */
export function buyExpPack(
	userId: Id,
	itemRef: string,
	requestId: string,
	amount = 1,
	expectedPrice?: number
): Promise<PurchaseResult> {
	const req = {
		fingerprint: purchaseFingerprint({
			items: copies(amount, itemRef),
			kind: "exppack",
		}),
		requestId,
	};
	return purchaseOnce(userId, req, async () => {
		const buyer = await getProfileByUserId(userId);
		const item = await getStoreItem(itemRef);
		if (!isExpPack(item)) {
			throw new CommerceError(404, "ITEM_NOT_FOUND", "Item not found");
		}
		// A shop sale discounts EXP packs too (#311).
		const price = salePrice(item.price ?? 0, item.sale);
		assertShownPrice(price, expectedPrice, "gems");
		return executePurchase(buyer, req, {
			currency: "gems",
			kind: "exppack",
			lines: copies(amount, { item, price }),
			reason: "shop.exppack",
			recipient: null,
		});
	});
}
