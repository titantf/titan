// A withdrawal of picked TF2 items as its player and the staff read it: the
// items, and how far the delivery is. Pure: it only reads the stored order.
import type {
	ExchangeOrderItem,
	ItemOrderDelivery,
} from "@hype/contracts/item-withdrawals";

import type { ExchangeOrderLean } from "./exchange";

/** A picked copy as the order stores it. */
export interface OrderItemLean {
	assetId: string;
	classes?: string[];
	gems: number;
	iconUrl?: string;
	key: string;
	marketName?: string;
	name: string;
	quality?: number;
	scrap: number;
}

type ItemOrder = Pick<
	ExchangeOrderLean,
	"handledById" | "items" | "payout" | "status"
>;

export const orderItems = (order: ItemOrder): OrderItemLean[] =>
	order.items ?? [];

export const isItemOrder = (order: ItemOrder): boolean =>
	orderItems(order).length > 0;

export const serializeOrderItems = (order: ItemOrder): ExchangeOrderItem[] =>
	orderItems(order).map((item) => ({
		assetId: item.assetId,
		classes: item.classes ?? [],
		gems: item.gems,
		iconUrl: item.iconUrl ?? "",
		name: item.name,
		quality: item.quality ?? 6,
	}));

const OFFER_CLOSED = "The trade offer was declined or ran out.";
const STAFF_GAVE_BACK = "Staff gave it back.";
/** Why the bot gave an order back, in words for the player. */
const RETURN_REASONS: ReadonlyMap<string, string> = new Map([
	["CANNOT_TRADE", "Steam does not let your account trade right now."],
	[
		"ESCROW",
		"Steam holds your trades. Turn on the Steam Guard mobile app, then order again.",
	],
	[
		"TRADE_URL",
		"Your Steam trade link does not work. Set a new one in settings, then order again.",
	],
]);

function returnReason({ handledById, payout, status }: ItemOrder): string {
	if (status === "cancelled") {
		return "You cancelled it.";
	}
	if (payout?.state !== "returned") {
		return STAFF_GAVE_BACK;
	}
	// Staff who close one the bot gave up on leave "returned" too, often without
	// any offer: only they are named on the order, the bot never is.
	const closed = handledById ? STAFF_GAVE_BACK : OFFER_CLOSED;
	return RETURN_REASONS.get(payout.reason ?? "") ?? closed;
}

/** How far an item withdrawal is; null for every other order. */
export function itemDelivery(order: ItemOrder): ItemOrderDelivery | null {
	if (!isItemOrder(order)) {
		return null;
	}
	const { payout, status } = order;
	if (status === "delivered" && payout?.state !== "reversed") {
		return { offerId: null, reason: null, step: "accepted" };
	}
	if (status === "refunded" || status === "cancelled") {
		return { offerId: null, reason: returnReason(order), step: "returned" };
	}
	if (
		status === "failed" ||
		payout?.state === "review" ||
		payout?.state === "reversed"
	) {
		return { offerId: null, reason: null, step: "checking" };
	}
	// Before the bot confirmed the offer, Steam does not show it to the player.
	return payout?.state === "sent" && payout.activeAt && payout.tradeOfferId
		? { offerId: payout.tradeOfferId, reason: null, step: "sent" }
		: { offerId: null, reason: null, step: "held" };
}
