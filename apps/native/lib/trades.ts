// Pure view logic for trade offers (bun-tested).
import type { OfferSide, TradeOffer } from "@hype/contracts/market";

import { formatCredits, formatNumber } from "./format";

export type TradeAction = "accept" | "decline" | "cancel";

/** Actions the viewer may take on an offer (only while it is pending). */
export function tradeActions(
	offer: Pick<TradeOffer, "role" | "status">
): TradeAction[] {
	if (offer.status !== "pending") {
		return [];
	}
	return offer.role === "partner" ? ["accept", "decline"] : ["cancel"];
}

/** Status after a successful action (for optimistic updates). */
export const STATUS_AFTER: Record<TradeAction, TradeOffer["status"]> = {
	accept: "accepted",
	cancel: "cancelled",
	decline: "declined",
};

/** The viewer's side and the other party's side of an offer. */
export function sidesOf(
	offer: Pick<TradeOffer, "partner" | "role" | "sender">
): {
	mine: OfferSide;
	theirs: OfferSide;
} {
	return offer.role === "sender"
		? { mine: offer.sender, theirs: offer.partner }
		: { mine: offer.partner, theirs: offer.sender };
}

/** "2 items · $1.50 · 10 gems", or "nothing". */
export function describeSide(
	side: Pick<OfferSide, "credits" | "gems" | "items">
): string {
	const parts: string[] = [];
	if (side.items.length > 0) {
		parts.push(
			`${formatNumber(side.items.length)} ${side.items.length === 1 ? "item" : "items"}`
		);
	}
	if (side.credits > 0) {
		parts.push(formatCredits(side.credits));
	}
	if (side.gems > 0) {
		parts.push(
			`${formatNumber(side.gems)} ${side.gems === 1 ? "gem" : "gems"}`
		);
	}
	return parts.length > 0 ? parts.join(" · ") : "nothing";
}

export const STATUS_LABEL: Record<TradeOffer["status"], string> = {
	accepted: "Accepted",
	cancelled: "Cancelled",
	declined: "Declined",
	expired: "Expired",
	invalid: "Invalid",
	pending: "Pending",
};
