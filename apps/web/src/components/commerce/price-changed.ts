import { ApiError } from "@/lib/api-client";

import type { ShopItem } from "./types";

/** The price now (cents) of a purchase refused with 409 PRICE_CHANGED, else null. */
export function changedPrice(error: unknown): number | null {
	if (!(error instanceof ApiError) || error.code !== "PRICE_CHANGED") {
		return null;
	}
	const price = (error.details as { price?: unknown } | undefined)?.price;
	return typeof price === "number" ? price : null;
}

/** The item at the price the server just named, its sale badge to match. */
export function withNewPrice<T extends ShopItem>(item: T, price: number): T {
	const base = Math.max(item.price, price);
	return {
		...item,
		price: base,
		sale: base > 0 ? 1 - price / base : 0,
		salePrice: price,
	};
}
