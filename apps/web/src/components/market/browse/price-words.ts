// The words and numbers around a price on the Marketplace: how a listing
// compares with the lowest one, the prices the sell dialog suggests, the cap
// in plain words and how much of a wanted set the viewer owns. Pure
// functions, unit-tested in price-words.test.ts.

import { isCraftedQuality } from "@hype/contracts/items";
import { LISTING_PRICE_MULTIPLIER } from "@hype/contracts/market-limits";
import { dollarInputToCents } from "@hype/contracts/money";
import { plainEnglish, type Translate } from "@/i18n/translate";

import { formatCredits } from "@/lib/format";

export interface PriceComparison {
	/** Cents above the lowest listing (0 for the lowest). */
	diff: number;
	kind: "lowest" | "above";
	/** "Lowest" or "+$0.40 credits", drawn by `CurrencyText`. */
	label: string;
}

/**
 * How `price` compares with the lowest credit listing of the item. Null when
 * there is nothing to compare with. A listing at the lowest price is
 * "Lowest", also when several share it.
 */
export function comparePrice(
	price: number,
	lowest: number | null | undefined,
	t: Translate = plainEnglish
): PriceComparison | null {
	if (lowest === null || lowest === undefined || lowest <= 0 || price <= 0) {
		return null;
	}
	if (price <= lowest) {
		return { diff: 0, kind: "lowest", label: t("Lowest") };
	}
	const diff = price - lowest;
	return {
		diff,
		kind: "above",
		label: `+${formatCredits(diff, { unit: true })}`,
	};
}

/** The shop price in credits: a price in gems counts at the site's gem rate. */
export const creditPrice = (item: {
	price: number;
	shopValue?: number;
}): number => item.shopValue ?? item.price;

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
export function suggestedPrices(
	{
		lowest,
		lastSale,
		cap,
	}: {
		/** Lowest credit listing of the item, in cents. */
		lowest: number | null;
		/** Price of the newest credit sale, in cents. */
		lastSale: number | null;
		cap: number | null;
	},
	t: Translate = plainEnglish
): PriceSuggestion[] {
	const raw: PriceSuggestion[] = [];
	if (lowest !== null && lowest > 0) {
		raw.push({ cents: lowest, id: "match", label: t("Match lowest") });
		const under = undercut(lowest);
		if (under !== null) {
			raw.push({ cents: under, id: "undercut", label: t("Undercut by 1%") });
		}
	}
	if (lastSale !== null && lastSale > 0) {
		raw.push({ cents: lastSale, id: "last", label: t("Last sale") });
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

/**
 * Why a typed price is not an amount to pay, in words; null when it is one.
 * The server refuses a third decimal instead of rounding it.
 */
export function amountError(
	price: string,
	t: Translate = plainEnglish
): string | null {
	if (!(Number(price) > 0)) {
		return t("Enter a price above $0.");
	}
	return dollarInputToCents(price) === null
		? t("Use at most two decimals, like 4.25.")
		: null;
}

/** The price is above the cap of this item. */
export const overCap = (cents: number | null, cap: number | null): boolean =>
	cents !== null && cap !== null && cents > cap;

/**
 * The cap in plain words, for under the price field. A Titanium item has no
 * shop price of its own: the server caps it by the item it was made from. The
 * same goes for a crafted item, and a Chemistry Set has a limit by its rarity.
 * `inGems`: the shop sells it for gems, and `shopPrice` is what they are worth.
 */
export function capWords(
	shopPrice: number,
	quality?: string,
	t: Translate = plainEnglish,
	inGems = false
): string {
	const cap = listingCap(shopPrice);
	if (cap !== null && inGems) {
		return t(
			"The most you can ask is {price}: twice what its shop price in gems is worth.",
			{ price: formatCredits(cap, { unit: true }) }
		);
	}
	if (cap !== null) {
		return t(
			"The most you can ask is {price}: twice the shop price of {shopPrice}.",
			{
				price: formatCredits(cap, { unit: true }),
				shopPrice: formatCredits(shopPrice, { unit: true }),
			}
		);
	}
	if (quality === "Titanium") {
		return t(
			"A Titanium item can be listed for at most twice the shop price of the item it was made from."
		);
	}
	if (isCraftedQuality(quality)) {
		return t(
			"A crafted item can be listed for at most twice the shop price of the item it was made from, a Chemistry Set for at most a fixed price set by its rarity."
		);
	}
	return t(
		"This item is not sold in the shop, so its price has no upper limit."
	);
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
	wants: readonly { have?: number; quantity: number }[],
	t: Translate = plainEnglish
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
	let label = t("You have {owned} of {needed}", { needed, owned });
	if (owned >= needed) {
		label =
			needed === 1 ? t("You have it") : t("You have all {needed}", { needed });
	}
	return { label, needed, owned };
}

/** "Stack of 3" for a listing that sells several as one; null for a single copy. */
export const stackLabel = (
	quantity: number | undefined,
	t: Translate = plainEnglish
): string | null =>
	quantity !== undefined && quantity > 1
		? t("Stack of {quantity}", { quantity })
		: null;
