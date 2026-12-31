import { afterTradeTax } from "@hype/contracts/trade-tax-limits";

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
 * Whose item of an open offer is gone (sold, used, traded): "mine" for the
 * viewer's own, else the other player. Null while every item is there.
 */
export function goneFrom(offer: TradeOffer) {
	const [mine, theirs] =
		offer.role === "sender"
			? [offer.sender, offer.partner]
			: [offer.partner, offer.sender];
	if (mine.items.some((entry) => entry.gone)) {
		return "mine" as const;
	}
	return theirs.items.some((entry) => entry.gone) ? theirs.user : null;
}

/**
 * What the viewer gives and gets, after the trade tax, when they accept
 * `offer` (accepting moves items irreversibly). `oneSided` is true when the
 * viewer receives nothing.
 */
export function acceptSummary(offer: TradeOffer) {
	const mine = offer.role === "sender" ? offer.sender : offer.partner;
	const theirs = offer.role === "sender" ? offer.partner : offer.sender;
	return {
		get: describeSide(afterTradeTax(theirs, offer.taxPercent)),
		give: describeSide(mine),
		oneSided: isEmpty(theirs),
	};
}
