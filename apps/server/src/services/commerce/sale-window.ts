// When a shop item is on sale (#312). Staff may give an item a first and a
// last moment (StoreItem.saleStartsAt and saleEndsAt, both optional). Outside
// of them no list shows it and nobody can buy it. This file is the one rule:
// the lists filter with it, and every purchase checks it again inside its
// money transaction (./sale-rules).
import { CommerceError } from "./errors";
import {
	cleanItemName,
	isSoldInShop,
	type StoreItemLean,
	serializeItem,
	soldInShopFilter,
} from "./items";
import type { PurchaseLine } from "./purchase";
import type { ObjectId } from "./types";

type SaleWindow = Pick<StoreItemLean, "saleEndsAt" | "saleStartsAt">;

/** Where an item stands: before its first moment, on sale, or after its last. */
export function saleStateOf(
	item: SaleWindow,
	now = Date.now()
): "ended" | "on" | "soon" {
	const endsAt = item.saleEndsAt ?? 0;
	if (endsAt > 0 && endsAt <= now) {
		return "ended";
	}
	return (item.saleStartsAt ?? 0) > now ? "soon" : "on";
}

export const isOnSaleNow = (item: SaleWindow, now = Date.now()): boolean =>
	saleStateOf(item, now) === "on";

/** The Mongo filter of `isOnSaleNow`; an item without the fields is on sale. */
export const onSaleFilter = (now = Date.now()) => ({
	saleEndsAt: { $not: { $gt: 0, $lte: now } },
	saleStartsAt: { $not: { $gt: now } },
});

/** What the shop sells at this moment: isSoldInShop, inside its window. */
export const isInShopNow = (item: StoreItemLean, now = Date.now()): boolean =>
	isSoldInShop(item) && isOnSaleNow(item, now);

/** The Mongo filter of `isInShopNow`. */
export const inShopFilter = (now = Date.now()) => ({
	...soldInShopFilter,
	...onSaleFilter(now),
});

/** Refuse the first of `items` that is not on sale now. */
export function assertOnSale(
	items: readonly (SaleWindow & Pick<StoreItemLean, "name">)[],
	now = Date.now()
): void {
	for (const item of items) {
		const state = saleStateOf(item, now);
		const name = cleanItemName(item.name);
		if (state === "ended") {
			throw new CommerceError(
				409,
				"SALE_ENDED",
				`The sale of ${name} has ended. Nothing was charged.`
			);
		}
		if (state === "soon") {
			throw new CommerceError(
				409,
				"SALE_NOT_STARTED",
				`${name} is not on sale yet. Nothing was charged.`
			);
		}
	}
}

/* ---------------------------------- cart ---------------------------------- */

/**
 * What a cart holds that is not on sale now, for the notice on the cart page:
 * `{ ended }`, or nothing when everything can be bought.
 */
export function endedInCart(
	rows: readonly { _id: ObjectId; quantity: number }[],
	items: readonly StoreItemLean[]
) {
	const now = Date.now();
	const byId = new Map(items.map((item) => [String(item._id), item]));
	const ended = rows.flatMap(({ _id, quantity }) => {
		const item = byId.get(String(_id));
		return item && isSoldInShop(item) && !isOnSaleNow(item, now)
			? [{ item: serializeItem(item), quantity }]
			: [];
	});
	return ended.length > 0 ? { ended } : {};
}

/**
 * The part of a cart that can be paid now. What is not on sale any more stays
 * in the cart and is not charged. The checkout is refused when that is all
 * there is, or when the buyer still saw it in the total they agreed to
 * (`expectedTotal`; without one nobody knows what they saw).
 */
export function payableCart(
	cart: { cartIds: ObjectId[]; lines: PurchaseLine[] },
	expectedTotal?: number
): { cartIds: ObjectId[]; lines: PurchaseLine[] } {
	const now = Date.now();
	const open = cart.lines.map(({ item }) => isOnSaleNow(item, now));
	if (!open.includes(false)) {
		return cart;
	}
	const lines = cart.lines.filter((_, i) => open[i]);
	const total = lines.reduce((sum, { price }) => sum + price, 0);
	if (
		lines.length === 0 ||
		expectedTotal === undefined ||
		total < expectedTotal
	) {
		assertOnSale(
			cart.lines.map(({ item }) => item),
			now
		);
	}
	return { cartIds: cart.cartIds.filter((_, i) => open[i]), lines };
}
