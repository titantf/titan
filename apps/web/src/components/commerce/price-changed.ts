import {
	SHOP_CURRENCIES,
	type ShopCurrency,
} from "@hype/contracts/shop-currency";

import { ApiError } from "@/lib/api-client";

import type { GiftShop, ShopItem } from "./types";

/** The price now, in `changedCurrency`, of a purchase refused with 409 PRICE_CHANGED, else null. */
export function changedPrice(error: unknown): number | null {
	if (!(error instanceof ApiError) || error.code !== "PRICE_CHANGED") {
		return null;
	}
	const price = (error.details as { price?: unknown } | undefined)?.price;
	return typeof price === "number" ? price : null;
}

/** What the price of such a refusal is in: credits, unless it says so (#233). */
export function changedCurrency(error: unknown): ShopCurrency {
	const details = error instanceof ApiError ? error.details : undefined;
	const named = (details as { currency?: unknown } | undefined)?.currency;
	return SHOP_CURRENCIES.find((one) => one === named) ?? "credits";
}

/** The gift shop with one item at the price the server just named (#2218). */
export function giftsWithNewPrice(
	shop: GiftShop,
	itemId: string,
	price: number
): GiftShop {
	const shelf = (items: ShopItem[]) =>
		items.map((item) =>
			item.id === itemId ? withNewPrice(item, price) : item
		);
	return {
		cheatcodes: shelf(shop.cheatcodes),
		exppacks: shelf(shop.exppacks),
		giftcards: shelf(shop.giftcards),
		plus: shelf(shop.plus),
	};
}

/** The item at the price the server just named, its sale badge to match. */
export function withNewPrice<T extends ShopItem>(
	item: T,
	price: number,
	currency: ShopCurrency = "credits"
): T {
	if (currency !== (item.currency ?? "credits")) {
		return {
			...item,
			currency: currency === "credits" ? undefined : currency,
			price,
			sale: 0,
			salePrice: price,
		};
	}
	const base = Math.max(item.price, price);
	return {
		...item,
		price: base,
		sale: base > 0 ? 1 - price / base : 0,
		salePrice: price,
	};
}
