import { plainText } from "@hype/contracts/colour-codes";
import { api } from "@/lib/api-client";

import type { PurchaseResult, Recipient, ShopItem } from "./types";

/** What the gift shop sells, what it is paid in, and the buy call. */
export type Kind = "plus" | "giftcard" | "exppack";

/** What a kind is paid in. */
export const currencyOf = (kind: Kind) =>
	kind === "giftcard" ? "credits" : "gems";

/** What one costs today: a shop sale is taken off EXP packs only (#311). */
export const giftPrice = (item: ShopItem, kind: Kind) =>
	kind === "exppack" ? item.salePrice : item.price;

/**
 * Where signing in to buy a gift comes back to: the same gift, for the same
 * player when a "Send a gift" link brought the visitor here.
 */
export function giftSignInPath(
	item: Pick<ShopItem, "id">,
	{ occasion, to }: { occasion?: "birthday"; to?: string } = {}
): string {
	const query = new URLSearchParams({ item: item.id });
	if (to) {
		query.set("to", to);
	}
	if (occasion) {
		query.set("occasion", occasion);
	}
	return `/gifts?${query}`;
}

/** The moment's label and stamp and the toast after a purchase or a gift. */
export function boughtWords(res: PurchaseResult): {
	label: string;
	stamp: string;
	toast: string;
} {
	const first = res.items[0]?.name ? plainText(res.items[0].name) : undefined;
	const name = first ?? "a gift";
	if (res.recipient) {
		return {
			label: `Sent ${name} to ${res.recipient.name}`,
			stamp: "Sent",
			toast: `You sent ${name} to ${res.recipient.name}`,
		};
	}
	return {
		label: `Bought: ${name}`,
		stamp: "Purchased",
		toast: `${first ?? "Item"} added to your inventory`,
	};
}

/**
 * Buys the selected item: an exp pack for the buyer, a gift for the
 * recipient. `offFeed` keeps the gift off the drops feed (#1061).
 */
export function buyGift(
	{ item, kind }: { item: ShopItem; kind: Kind },
	recipient: Recipient | null,
	idempotencyKey: string,
	offFeed = false
) {
	const expectedPrice = giftPrice(item, kind);
	if (kind === "exppack") {
		return api.post<PurchaseResult>(
			"/api/commerce/exppacks/buy",
			{ expectedPrice, itemId: item.id },
			{ idempotencyKey }
		);
	}
	return api.post<PurchaseResult>(
		kind === "plus"
			? "/api/commerce/gifts/plus"
			: "/api/commerce/gifts/giftcard",
		{ expectedPrice, itemId: item.id, offFeed, recipientId: recipient?.id },
		{ idempotencyKey }
	);
}
