// Items can be priced in credits or gems (#233), so a cart can be paid in both.
// The price fields of `StoreItem` (./items) and what a `ShopPurchase`
// (./commerce) cost.
import {
	SHOP_CURRENCIES,
	SHOP_CURRENCY_PRICE_MAX,
} from "@hype/contracts/shop-currency";

/**
 * What the shop charges for an item. In gems the price is `currencyPrice`, and
 * `price` and `sale` are 0: everything that counts in credits (buy-back, deals,
 * bundles) leaves the item alone.
 */
export const shopCurrencyFields = {
	currency: { default: "credits", enum: SHOP_CURRENCIES, type: String },
	currencyPrice: {
		default: 0,
		max: SHOP_CURRENCY_PRICE_MAX,
		min: 0,
		type: Number,
	},
} as const;

/** The currency of `total`: credits when any were paid. */
export const paidCurrency = {
	enum: SHOP_CURRENCIES,
	required: true,
	type: String,
} as const;

/** What a mixed cart cost besides `total`; unset without any. */
export const otherTotals = {
	default: undefined,
	type: [{ _id: false, amount: Number, currency: String }],
};
