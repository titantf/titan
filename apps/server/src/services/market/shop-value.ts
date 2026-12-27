// What the shop price of an item is worth in credits. An item priced in gems
// (#233) has no price in credits: it counts at the rate the site buys gems
// for, the same as on the Sell Gems page. The Marketplace price cap and the
// value of a gift both read it here.
import {
	OTHER_SHOP_CURRENCIES,
	type OtherShopCurrency,
} from "@hype/contracts/shop-currency";

import { SELL_GEM_CREDIT_CENTS } from "../commerce/constants";
import { otherCurrencyOf } from "../commerce/items";

/** Credits (cents) one unit of the currency is worth. */
const CREDIT_CENTS: Record<OtherShopCurrency, number> = {
	gems: SELL_GEM_CREDIT_CENTS,
};

/** The shop price of a catalogue item, as it is stored. */
export type ShopPriced = Parameters<typeof otherCurrencyOf>[0] & {
	price?: number | null;
};

/** The fields of `ShopPriced`, for a query. */
export const SHOP_PRICE_FIELDS = {
	currency: 1,
	currencyPrice: 1,
	price: 1,
} as const;

/** Catalogue items with a shop price, in credits or gems. */
export const shopPricedFilter = {
	$or: [
		{ price: { $gt: 0 } },
		{
			currency: { $in: [...OTHER_SHOP_CURRENCIES] },
			currencyPrice: { $gt: 0 },
		},
	],
};

/** The credits (cents) a price in gems is worth; null for any other item. */
export function gemPriceValue(item: ShopPriced): number | null {
	const currency = otherCurrencyOf(item);
	return currency
		? Math.round((item.currencyPrice ?? 0) * CREDIT_CENTS[currency])
		: null;
}

/** The shop price in credits (cents), sale ignored; 0 without a price. */
export const creditValueOf = (item: ShopPriced): number =>
	gemPriceValue(item) ?? Math.max(0, Math.round(item.price ?? 0));
