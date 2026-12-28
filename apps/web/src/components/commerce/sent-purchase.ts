import type { ShopCurrency } from "@hype/contracts/shop-currency";

import type { AttemptKeys } from "@/lib/attempt-keys";

import type { ShopItemDetail } from "./types";

/** One press on Buy: what was sent, whatever the window shows by now. */
export interface SentPurchase {
	amount: number;
	currency: ShopCurrency;
	item: ShopItemDetail | undefined;
	itemId: string | null;
}

const scopeOf = ({ itemId }: SentPurchase) => `buy:${itemId}`;

/** The key of this purchase: a press after a lost answer sends it again. */
export const purchaseKey = (attempts: AttemptKeys, sent: SentPurchase) =>
	attempts.keyFor(scopeOf(sent), {
		amount: sent.amount,
		currency: sent.currency,
		price: sent.item?.salePrice,
	});

/**
 * It went through: buying the same item once more is a new purchase, also when
 * its window was closed or shows another item since.
 */
export const purchaseDone = (attempts: AttemptKeys, sent: SentPurchase) =>
	attempts.done(scopeOf(sent));

/** It failed. True when the same press can never succeed. */
export const purchaseFailed = (
	attempts: AttemptKeys,
	sent: SentPurchase,
	error: unknown
): boolean => attempts.settle(scopeOf(sent), error);
