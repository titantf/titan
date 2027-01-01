// What a TF2 item usually trades for, as the Outpost shows it beside the item
// (#1375): keys and metal, and the same in gems. A guide next to a trade, not
// a price of the board itself (./price.ts): it never decides what a trader
// may ask. An item nobody knows a price of carries none.

import { z } from "zod";

import { SCRAP_PER_REFINED } from "./price";

/**
 * Where a price comes from: the median of current backpack.tf listings, or
 * metal, which is its own measure. `shop` is a key: the median of its listings
 * when `listings` is not 0, else the site shop's own price.
 */
export const ITEM_PRICE_SOURCES = ["listings", "metal", "shop"] as const;

export const itemPriceSchema = z.object({
	/** For one item, at the gems the shop pays for refined metal. */
	gems: z.number().int(),
	/** The scrap one key is worth: on backpack.tf, else at the shop's prices. */
	keyScrap: z.number().int().min(1),
	/** Listings the median was taken from; 0 without a median. */
	listings: z.number().int(),
	/** All of it in scrap, keys included. Halves exist: a weapon is 0.05 ref. */
	scrap: z.number().min(0),
	source: z.enum(ITEM_PRICE_SOURCES),
	/** When the listings were read; left out without a median. */
	updatedAt: z.iso.datetime().optional(),
});
export type ItemPrice = z.infer<typeof itemPriceSchema>;

const CENTS = 100;
/** From here on, a part of a key says nothing in a short price. */
const WHOLE_KEYS_FROM = 100;

/** Scrap as refined with two decimals, the way traders cut it: 12 is "1.33". */
function refinedText(scrap: number): string {
	const refined = Math.floor((scrap * CENTS) / SCRAP_PER_REFINED) / CENTS;
	const text = Number.isInteger(refined) ? String(refined) : refined.toFixed(2);
	return `${text} ref`;
}

/** "1 key", "2.5 keys", "1,200 keys". */
function keysText(keys: number): string {
	return `${keys.toLocaleString("en-US", { maximumFractionDigits: 2 })} ${keys === 1 ? "key" : "keys"}`;
}

/** A value in full, as traders write it: "2 keys, 1.33 ref", "0.05 ref". */
export function formatScrap(scrap: number, keyScrap: number): string {
	const keys = Math.floor(scrap / keyScrap);
	const rest = scrap - keys * keyScrap;
	const parts: string[] = [];
	if (keys > 0) {
		parts.push(keysText(keys));
	}
	if (rest > 0 || keys === 0) {
		parts.push(refinedText(rest));
	}
	return parts.join(", ");
}

/** The same value short enough to stand under a picture: "2.35 keys". */
export function formatScrapShort(scrap: number, keyScrap: number): string {
	if (scrap < keyScrap) {
		return refinedText(scrap);
	}
	const keys = scrap / keyScrap;
	return keysText(
		keys >= WHOLE_KEYS_FROM
			? Math.round(keys)
			: Math.floor(keys * CENTS) / CENTS
	);
}

/** One line of a trade side: an item, how many of it, its price when known. */
export interface PriceLine {
	price?: ItemPrice;
	quantity: number;
}

export interface PriceTotal {
	gems: number;
	keyScrap: number;
	scrap: number;
	/** Items on this side the total leaves out: nobody knows their price. */
	unpriced: number;
}

/**
 * What the priced items of a side come to, and how many have no price. Null
 * when none has one: then there is no total to show.
 */
export function totalPrice(lines: readonly PriceLine[]): PriceTotal | null {
	const priced = lines.flatMap(({ price, quantity }) =>
		price ? [{ price, quantity }] : []
	);
	const [first] = priced;
	if (!first) {
		return null;
	}
	const count = (some: readonly PriceLine[]) =>
		some.reduce((sum, { quantity }) => sum + quantity, 0);
	return {
		gems: priced.reduce(
			(sum, line) => sum + line.price.gems * line.quantity,
			0
		),
		keyScrap: first.price.keyScrap,
		scrap: priced.reduce(
			(sum, line) => sum + line.price.scrap * line.quantity,
			0
		),
		unpriced: count(lines) - count(priced),
	};
}
