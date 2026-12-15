import { plainText } from "@hype/contracts/colour-codes";
import { api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";

import type { PurchaseResult, Recipient, ShopItem } from "./types";

/** What the gift shop sells, its price and button words, and the buy call. */
export type Kind = "plus" | "giftcard" | "exppack";

export const priceLabel = (kind: Kind, price: number) =>
	kind === "giftcard" ? formatCredits(price) : `${formatNumber(price)} gems`;

/** The buy button: send or buy for the price, or which balance is short. */
export function buyLabel(
	kind: Kind,
	price: number,
	affordable: boolean
): string {
	if (!affordable) {
		return `Not enough ${kind === "giftcard" ? "credits" : "gems"}`;
	}
	return `${kind === "exppack" ? "Buy" : "Send"} for ${priceLabel(kind, price)}`;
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

/** Buys the selected item: an exp pack for the buyer, a gift for the recipient. */
export function buyGift(
	{ item, kind }: { item: ShopItem; kind: Kind },
	recipient: Recipient | null,
	idempotencyKey: string
) {
	if (kind === "exppack") {
		return api.post<PurchaseResult>(
			"/api/commerce/exppacks/buy",
			{ itemId: item.id },
			{ idempotencyKey }
		);
	}
	return api.post<PurchaseResult>(
		kind === "plus"
			? "/api/commerce/gifts/plus"
			: "/api/commerce/gifts/giftcard",
		{ itemId: item.id, recipientId: recipient?.id },
		{ idempotencyKey }
	);
}
