// Prices on the TF2 trading board are in-game currency only: Mann Co. Supply
// Crate Keys and metal. Never real money, never titan.tf credits or gems.
//
// Metal is counted in scrap, the smallest unit, so all arithmetic is on
// integers: 1 reclaimed = 3 scrap, 1 refined = 9 scrap. Traders write metal
// in refined with two decimals where each scrap is .11 ("1.33 ref" is one
// refined and one reclaimed, 12 scrap).

import { z } from "zod";

export const SCRAP_PER_RECLAIMED = 3;
export const SCRAP_PER_REFINED = 9;
/** The refined decimals step per scrap: 0.11, 0.22, ... 0.88. */
const REFINED_DECIMAL_PER_SCRAP = 11;

export const MAX_PRICE_KEYS = 100_000;
/** 10,000 refined, far above any metal-only price. */
export const MAX_PRICE_SCRAP = 10_000 * SCRAP_PER_REFINED;

/** Keys and scrap only: strict, so any extra field (usd, cents) is refused. */
export const priceSchema = z
	.strictObject({
		keys: z.number().int().min(0).max(MAX_PRICE_KEYS),
		scrap: z.number().int().min(0).max(MAX_PRICE_SCRAP),
	})
	.refine((price) => price.keys > 0 || price.scrap > 0, {
		message: "A price needs at least one key or one scrap",
	});
export type Price = z.infer<typeof priceSchema>;

const REFINED_PATTERN = /^(?<whole>\d{1,6})(?:\.(?<decimals>\d{2}))?$/u;

/**
 * Parses metal written in refined ("2", "1.33", "0.11") into scrap.
 * Returns undefined for anything that is not a whole number of scrap.
 */
export function refinedToScrap(text: string): number | undefined {
	const match = REFINED_PATTERN.exec(text.trim());
	if (!match) {
		return;
	}
	const whole = Number(match[1]);
	const decimals = Number(match[2] ?? "0");
	if (decimals % REFINED_DECIMAL_PER_SCRAP !== 0) {
		return;
	}
	const scrap = decimals / REFINED_DECIMAL_PER_SCRAP;
	if (scrap >= SCRAP_PER_REFINED) {
		return;
	}
	return whole * SCRAP_PER_REFINED + scrap;
}

/** Writes scrap as refined the way traders do: 12 scrap is "1.33". */
export function scrapToRefined(scrap: number): string {
	const whole = Math.floor(scrap / SCRAP_PER_REFINED);
	const rest = scrap % SCRAP_PER_REFINED;
	if (rest === 0) {
		return String(whole);
	}
	const decimals = String(rest * REFINED_DECIMAL_PER_SCRAP).padStart(2, "0");
	return `${whole}.${decimals}`;
}

/** "2 keys, 1.33 ref", "1 key", "0.11 ref". */
export function formatPrice(price: Price): string {
	const parts: string[] = [];
	if (price.keys > 0) {
		parts.push(`${price.keys} ${price.keys === 1 ? "key" : "keys"}`);
	}
	if (price.scrap > 0) {
		parts.push(`${scrapToRefined(price.scrap)} ref`);
	}
	return parts.join(", ");
}

/**
 * True when `offer` is at least `ask` in both keys and metal. The key to metal
 * rate moves with the market, so the board never converts one into the
 * other: a buy order meets a sell order only when it pays at least as many
 * keys and at least as much metal.
 */
export function priceCovers(offer: Price, ask: Price): boolean {
	return offer.keys >= ask.keys && offer.scrap >= ask.scrap;
}

/** Orders prices by keys, then metal. For sorting an order book for display. */
export function comparePrices(a: Price, b: Price): number {
	return a.keys - b.keys || a.scrap - b.scrap;
}
