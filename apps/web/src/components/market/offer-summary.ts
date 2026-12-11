import { formatCredits, formatNumber } from "@/lib/format";

import type { OfferSide, TradeOffer } from "./types";

/** "2 items, $1.50 credits and 10 Gems" — or "nothing". */
export function describeSide(
	side: Pick<OfferSide, "credits" | "gems"> & { items: readonly unknown[] }
): string {
	const parts: string[] = [];
	const count = side.items.length;
	if (count > 0) {
		parts.push(`${formatNumber(count)} ${count === 1 ? "item" : "items"}`);
	}
	if (side.credits > 0) {
		parts.push(formatCredits(side.credits, { unit: true }));
	}
	if (side.gems > 0) {
		parts.push(`${formatNumber(side.gems)} Gems`);
	}
	if (parts.length === 0) {
		return "nothing";
	}
	const last = parts.pop() as string;
	return parts.length ? `${parts.join(", ")} and ${last}` : last;
}

const isEmpty = (side: OfferSide) =>
	side.items.length === 0 && side.credits <= 0 && side.gems <= 0;

/**
 * What the viewer gives and gets when they accept `offer` (accepting moves
 * items irreversibly). `oneSided` is true when the viewer receives nothing.
 */
export function acceptSummary(offer: TradeOffer) {
	const mine = offer.role === "sender" ? offer.sender : offer.partner;
	const theirs = offer.role === "sender" ? offer.partner : offer.sender;
	return {
		get: describeSide(theirs),
		give: describeSide(mine),
		oneSided: isEmpty(theirs),
	};
}
