// The currencies a shop item can be priced in (#233). An item costs credits
// unless staff pick gems. Never real money, and never lucky coins: those can
// not be turned into items (#1770).
// Free of zod, so any page can use it.

import { fullCents, fullNumber } from "./number-format";

export const SHOP_CURRENCIES = ["credits", "gems"] as const;
export type ShopCurrency = (typeof SHOP_CURRENCIES)[number];

/** The ones besides credits: no sale, no voucher and no bulk discount. */
export const OTHER_SHOP_CURRENCIES = ["gems"] as const;
export type OtherShopCurrency = (typeof OTHER_SHOP_CURRENCIES)[number];

export const SHOP_CURRENCY_LABELS: Record<ShopCurrency, string> = {
	credits: "Credits",
	gems: "Gems",
};

/** Highest price in gems, so that a full cart stays an int32. */
export const SHOP_CURRENCY_PRICE_MAX = 10_000_000;

interface ItemPrices {
	currencyPrice: number;
	price: number;
}

/** A staff edit takes away the item's price in credits, or its last price. */
export const losesPrice = (before: ItemPrices, after: ItemPrices): boolean =>
	after.price === 0 &&
	(before.price > 0 || (before.currencyPrice > 0 && after.currencyPrice === 0));

/** What a cart or a purchase costs in one of the other currencies. */
export interface OtherTotal {
	amount: number;
	currency: OtherShopCurrency;
}

/** "$12.50", "1,200 gems" or "1 gem"; credits are cents. */
export function shopAmountText(currency: ShopCurrency, amount: number): string {
	if (currency === "credits") {
		return fullCents(amount);
	}
	return `${fullNumber(amount)} ${amount === 1 ? "gem" : "gems"}`;
}

/** "$12.50 and 200 gems": amounts in several currencies in one line. */
export const shopAmountsText = (
	amounts: readonly { amount: number; currency: ShopCurrency }[]
): string =>
	amounts
		.map(({ amount, currency }) => shopAmountText(currency, amount))
		.join(" and ");
