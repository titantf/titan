// Market listing rules of the sell, item and "My listings" screens: the price
// limit and the words for a listing that asks for items. Platform-free
// (bun-tested).
import { isCraftedQuality } from "@hype/contracts/items";
import {
	LISTING_PRICE_MULTIPLIER,
	type Listing,
	type MarketItem,
} from "@hype/contracts/market";

import { formatCreditsFull } from "./format";

type PricedItem = Pick<MarketItem, "price" | "quality" | "shopValue">;

/** The shop price in credits; one in gems counts for what the gems are worth. */
const shopCredits = (item: PricedItem): number => item.shopValue ?? item.price;

/** The most a seller may ask, in cents, or null without a limit. */
export function listingCap(item: PricedItem): number | null {
	const price = shopCredits(item);
	return price > 0 ? price * LISTING_PRICE_MULTIPLIER : null;
}

/** What the seller may ask for the item, in one line under the price field. */
export function capHint(item: PricedItem): string {
	const cap = listingCap(item);
	if (cap === null) {
		// The shop price of a Titanium or crafted item is that of the item it was
		// made from, which this answer does not carry; the server checks it.
		if (isCraftedQuality(item.quality)) {
			return `A crafted item can be listed for at most ${LISTING_PRICE_MULTIPLIER} times the shop price of the item it was made from, a Chemistry Set for at most a fixed price set by its rarity.`;
		}
		return item.quality === "Titanium"
			? `A Titanium item can be listed for at most ${LISTING_PRICE_MULTIPLIER} times the shop price of the item it was made from.`
			: "This item is not sold in the shop, so its price has no upper limit.";
	}
	const most = `The most you can ask is ${formatCreditsFull(cap)}: ${LISTING_PRICE_MULTIPLIER} times`;
	return item.shopValue === undefined
		? `${most} the shop price of ${formatCreditsFull(item.price)}.`
		: `${most} what its shop price in gems is worth.`;
}

/** "Asks for 2× Party Hat, Trail", or null for a listing sold for credits. */
export function wantsLine(
	listing: Pick<Listing, "forItems"> & {
		wants: { item: { name: string }; quantity: number }[];
	}
): string | null {
	if (!listing.forItems) {
		return null;
	}
	const wants = listing.wants.map(({ item, quantity }) =>
		quantity > 1 ? `${quantity}× ${item.name}` : item.name
	);
	return wants.length > 0 ? `Asks for ${wants.join(", ")}` : "Asks for items";
}

/**
 * What the item page says of the sellers it cannot show; null without any.
 * `more`: there are more of them than were counted.
 */
export function forItemsNote(count: number, more = false): string | null {
	if (count === 0) {
		return null;
	}
	return count === 1
		? "1 seller asks for items instead of credits. You can trade for it on the website."
		: `${count}${more ? "+" : ""} sellers ask for items instead of credits. You can trade for it on the website.`;
}
