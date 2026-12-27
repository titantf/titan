// What currency an item may be priced in, for a staff edit (#233): credits, or
// gems at a full price. Pure, like the other rules (./rules).
import {
	SHOP_CURRENCIES,
	SHOP_CURRENCY_PRICE_MAX,
} from "@hype/contracts/shop-currency";
import type {
	StaffItemFieldKey,
	StaffItemValues,
} from "@hype/contracts/staff-item-registry";

import { isSoldInShop } from "../../commerce/items";

export interface CurrencyProblem {
	code: string;
	fields: StaffItemFieldKey[];
	message: string;
}

/** The fields that decide whether an item can have its currency and price. */
export const CURRENCY_FIELDS: readonly StaffItemFieldKey[] = [
	"currency",
	"currencyPrice",
	"function",
	"price",
	"quality",
	"sale",
];

/** Why an item cannot have this currency and these prices, or null. */
export function currencyProblem(
	values: StaffItemValues
): CurrencyProblem | null {
	const { currency, currencyPrice, price, sale } = values;
	if (!(SHOP_CURRENCIES as readonly string[]).includes(currency)) {
		return {
			code: "ITEM_CURRENCY_UNKNOWN",
			fields: ["currency"],
			message: "The currency is credits or gems.",
		};
	}
	if (
		!Number.isSafeInteger(currencyPrice) ||
		currencyPrice < 0 ||
		currencyPrice > SHOP_CURRENCY_PRICE_MAX
	) {
		return {
			code: "ITEM_CURRENCY_PRICE_INVALID",
			fields: ["currencyPrice"],
			message: `The price in gems is a whole number from 0 to ${SHOP_CURRENCY_PRICE_MAX}.`,
		};
	}
	if (currency === "credits") {
		return currencyPrice === 0
			? null
			: {
					code: "ITEM_CURRENCY_MIXED",
					fields: ["currency", "currencyPrice"],
					message:
						"This item costs credits. Set its price in gems to 0, or pick another currency.",
				};
	}
	if (price > 0 || sale > 0) {
		return {
			code: "ITEM_CURRENCY_MIXED",
			fields: ["price", "sale"],
			message:
				"An item that costs gems has no price in credits and no sale. Set both to 0.",
		};
	}
	return currencyPrice > 0 && !isSoldInShop(values)
		? {
				code: "ITEM_CURRENCY_NOT_SOLD",
				fields: ["currency", "currencyPrice"],
				message:
					"Only items of the item shop can cost gems. Gift cards, Titan+, EXP packs and cheat codes have their own prices, and items that give a random item are not sold.",
			}
		: null;
}
