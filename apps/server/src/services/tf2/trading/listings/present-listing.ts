// Turns stored listings into the API's trade rows: the post fields, haves
// and wants.

import type { Listing, Want } from "@hype/contracts/tf2-trading/listing";
import { formatPrice, type Price } from "@hype/contracts/tf2-trading/price";
import type { Tf2ListingDoc } from "@hype/db";

import type { PriceOf } from "../../prices/item-prices";
import { presentItem, presentOwnedItem } from "../items/present-item";
import { type PostContext, presentPost } from "../posts/present";

/**
 * The stored want sub-document: one shape for every kind. A price in keys and
 * metal (kind "currency") is what wants were before they had a quantity;
 * currency-wants.ts turns each into items.
 */
interface StoredWant {
	item?: Extract<Want, { kind: "item" }>["item"] | null;
	kind: Want["kind"] | "currency";
	price?: Price | null;
	quantity?: number | null;
	text?: string | null;
}

function presentWant(stored: StoredWant, priceOf: PriceOf): Want {
	if (stored.kind === "item" && stored.item) {
		return {
			item: presentItem(stored.item, priceOf(stored.item.spec)),
			kind: "item",
			quantity: stored.quantity ?? 1,
		};
	}
	if (stored.kind === "currency" && stored.price) {
		return { kind: "offers", text: formatPrice(stored.price) };
	}
	return { kind: "offers", text: stored.text ?? "" };
}

export function presentListing(
	listing: Tf2ListingDoc,
	context: PostContext
): Listing {
	const { priceOf } = context;
	return {
		...presentPost(listing, context),
		haves: listing.haves.map((item) =>
			presentOwnedItem(item, priceOf(item.spec))
		),
		tradeOfferUrl: listing.tradeOfferUrl,
		wants: (listing.wants as StoredWant[]).map((want) =>
			presentWant(want, priceOf)
		),
	};
}
