// Turns stored listings into the API's trade rows: the post fields, haves
// and wants.

import type { Listing, Want } from "@hype/contracts/tf2-trading/listing";
import type { Tf2ListingDoc } from "@hype/db";

import { presentItem, presentOwnedItem } from "../items/present-item";
import type { PostContext } from "../posts/present";
import { presentPost } from "../posts/present";

/** The stored want sub-document: one shape for the three kinds. */
interface StoredWant {
	item?: Extract<Want, { kind: "item" }>["item"] | null;
	kind: Want["kind"];
	price?: { keys: number; scrap: number } | null;
	text?: string | null;
}

function presentWant(stored: StoredWant): Want {
	if (stored.kind === "item" && stored.item) {
		return { item: presentItem(stored.item), kind: "item" };
	}
	if (stored.kind === "currency" && stored.price) {
		return {
			kind: "currency",
			price: { keys: stored.price.keys, scrap: stored.price.scrap },
		};
	}
	return { kind: "offers", text: stored.text ?? "" };
}

export function presentListing(
	listing: Tf2ListingDoc,
	context: PostContext
): Listing {
	return {
		...presentPost(listing, context),
		haves: listing.haves.map(presentOwnedItem),
		tradeOfferUrl: listing.tradeOfferUrl,
		wants: (listing.wants as StoredWant[]).map(presentWant),
	};
}
