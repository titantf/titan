// Pure view logic for trade offers (bun-tested).
import type { OfferSide, TradeOffer } from "@hype/contracts/market";
import { afterTradeTax, tradeTaxOf } from "@hype/contracts/trade-tax-limits";

import { formatCreditsFull, formatNumberFull } from "./format";

export type TradeAction = "accept" | "decline" | "cancel";

/**
 * Why an open offer cannot be accepted now, in the words of the website
 * (offer-card.tsx): an item in it was sold, used or traded in the meantime.
 * Null while every item is there.
 */
export function goneNote(
	offer: Pick<TradeOffer, "partner" | "role" | "sender">
): string | null {
	const { mine, theirs } = sidesOf(offer);
	if (mine.items.some((entry) => entry.gone)) {
		return "You no longer have an item in this offer, so it can't be accepted now.";
	}
	return theirs.items.some((entry) => entry.gone)
		? `${theirs.user.name} no longer has an item in this offer, so it can't be accepted now.`
		: null;
}

/** Actions the viewer may take on an offer (only while it is pending). */
export function tradeActions(
	offer: Pick<TradeOffer, "partner" | "role" | "sender" | "status">
): TradeAction[] {
	if (offer.status !== "pending") {
		return [];
	}
	if (offer.role === "sender") {
		return ["cancel"];
	}
	// Accepting it would only end the offer for both players.
	return goneNote(offer) ? ["decline"] : ["accept", "decline"];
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

/**
 * In words, for alerts and screen readers: "2 items · $1.50 credits · 10 gems",
 * or "nothing". The exact amounts: a phone has no tooltip to look them up in.
 */
export function describeSide(
	side: Pick<OfferSide, "credits" | "gems" | "items">
): string {
	const parts: string[] = [];
	if (side.items.length > 0) {
		parts.push(
			`${formatNumberFull(side.items.length)} ${side.items.length === 1 ? "item" : "items"}`
		);
	}
	if (side.credits > 0) {
		parts.push(`${formatCreditsFull(side.credits)} credits`);
	}
	if (side.gems > 0) {
		parts.push(
			`${formatNumberFull(side.gems)} ${side.gems === 1 ? "gem" : "gems"}`
		);
	}
	return parts.length > 0 ? parts.join(" · ") : "nothing";
}

/**
 * What is left of a side's credits and gems after the trade tax (#147):
 * "$0.95 credits after 5% tax", or null when no tax is taken.
 */
export function taxNote(
	side: Pick<OfferSide, "credits" | "gems">,
	percent = 0
): string | null {
	const tax = tradeTaxOf(side, percent);
	return tax.credits > 0 || tax.gems > 0
		? `${describeSide({ ...afterTradeTax(side, percent), items: [] })} after ${percent}% tax`
		: null;
}

/** The question before accepting, with what the viewer gets after the tax. */
export function acceptQuestion(offer: TradeOffer): string {
	const { mine, theirs } = sidesOf(offer);
	const get = describeSide(afterTradeTax(theirs, offer.taxPercent));
	const taxed = taxNote(theirs, offer.taxPercent)
		? ` after ${offer.taxPercent}% tax`
		: "";
	return `You give ${describeSide(mine)} and get ${get}${taxed}. This cannot be undone.`;
}

/** The words of the website (offer-card.tsx). */
export const STATUS_LABEL: Record<TradeOffer["status"], string> = {
	accepted: "Accepted",
	cancelled: "Cancelled",
	declined: "Declined",
	expired: "Expired",
	invalid: "Ended",
	pending: "Pending",
};
