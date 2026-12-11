// The words and numbers around a price on the Marketplace: how a listing
// compares with the lowest one, the prices the sell dialog suggests, the cap
// in plain words and how much of a wanted set the viewer owns. Pure
// functions, unit-tested in price-words.test.ts.
import { LISTING_PRICE_MULTIPLIER } from "@hype/contracts/market-limits";

import { formatCredits } from "@/lib/format";

export interface PriceComparison {
	/** Cents above the lowest listing (0 for the lowest). */
	diff: number;
	kind: "lowest" | "above";
	/** "Lowest" or "+$0.40". */
	label: string;
}

/**
 * How `price` compares with the lowest credit listing of the item. Null when
 * there is nothing to compare with. A listing at the lowest price is
 * "Lowest", also when several share it.
 */
export function comparePrice(
	price: number,
	lowest: number | null | undefined
): PriceComparison | null {
	if (lowest === null || lowest === undefined || lowest <= 0 || price <= 0) {
		return null;
	}
	if (price <= lowest) {
		return { diff: 0, kind: "lowest", label: "Lowest" };
	}
	const diff = price - lowest;
	return { diff, kind: "above", label: `+${formatCredits(diff)}` };
}

/** Highest listing price in cents for a shop price, or null without a cap. */
export const listingCap = (shopPrice: number): number | null =>
	shopPrice > 0 ? shopPrice * LISTING_PRICE_MULTIPLIER : null;

export type SuggestionId = "match" | "undercut" | "last";

export interface PriceSuggestion {
	cents: number;
	id: SuggestionId;
	/** "Match lowest", "Undercut by 1%", "Last sale". */
	label: string;
}

/** 1% under `lowest`, rounded down to a cent; null when no cent is left to cut. */
export function undercut(lowest: number): number | null {
	const cents = Math.floor(lowest * 0.99);
	return cents >= 1 && cents < lowest ? cents : null;
}

/**
 * Prices worth a tap in the sell dialog, from what the market shows right
 * now. Each is held at the cap, and a price already offered by an earlier
 * chip is left out.
 */
export function suggestedPrices({
	lowest,
	lastSale,
	cap,
}: {
	/** Lowest credit listing of the item, in cents. */
	lowest: number | null;
	/** Price of the newest credit sale, in cents. */
	lastSale: number | null;
	cap: number | null;
}): PriceSuggestion[] {
	const raw: PriceSuggestion[] = [];
	if (lowest !== null && lowest > 0) {
		raw.push({ cents: lowest, id: "match", label: "Match lowest" });
		const under = undercut(lowest);
		if (under !== null) {
			raw.push({ cents: under, id: "undercut", label: "Undercut by 1%" });
		}
	}
	if (lastSale !== null && lastSale > 0) {
		raw.push({ cents: lastSale, id: "last", label: "Last sale" });
	}
	const seen = new Set<number>();
	const out: PriceSuggestion[] = [];
	for (const suggestion of raw) {
		const cents =
			cap === null ? suggestion.cents : Math.min(suggestion.cents, cap);
		if (!seen.has(cents)) {
			seen.add(cents);
			out.push({ ...suggestion, cents });
		}
	}
	return out;
}

/** The price is above the cap of this item. */
export const overCap = (cents: number | null, cap: number | null): boolean =>
	cents !== null && cap !== null && cents > cap;

/**
 * The cap in plain words, for under the price field. A Titanium item has no
 * shop price of its own: the server caps it by the item it was made from.
 */
export function capWords(shopPrice: number, quality?: string): string {
	const cap = listingCap(shopPrice);
	if (cap !== null) {
		return `The most you can ask is ${formatCredits(cap)}: twice the shop price of ${formatCredits(shopPrice)}.`;
	}
	if (quality === "Titanium") {
		return "A Titanium item can be listed for at most twice the shop price of the item it was made from.";
	}
	return "This item is not sold in the shop, so its price has no upper limit.";
}

/** Cents as the text of a dollar field: 410 becomes "4.10". */
export const dollarField = (cents: number): string => (cents / 100).toFixed(2);

export interface WantedProgress {
	/** "You have 2 of 3", "You have all 3", "You have it". */
	label: string;
	needed: number;
	owned: number;
}

/**
 * How much of what a listing asks for the viewer owns, counted in copies:
 * a want of 2 with 5 owned counts as 2.
 */
export function wantedProgress(
	wants: readonly { have?: number; quantity: number }[]
): WantedProgress | null {
	if (wants.length === 0) {
		return null;
	}
	let needed = 0;
	let owned = 0;
	for (const want of wants) {
		needed += want.quantity;
		owned += Math.min(Math.max(want.have ?? 0, 0), want.quantity);
	}
	let label = `You have ${owned} of ${needed}`;
	if (owned >= needed) {
		label = needed === 1 ? "You have it" : `You have all ${needed}`;
	}
	return { label, needed, owned };
}

/** "Stack of 3" for a listing that sells several as one; null for a single copy. */
export const stackLabel = (quantity: number | undefined): string | null =>
	quantity !== undefined && quantity > 1 ? `Stack of ${quantity}` : null;
