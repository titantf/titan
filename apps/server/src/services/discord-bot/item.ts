// What /item and /market show: a catalogue item found by name or id, its
// shop price and its market numbers. The same data as the public market page.
import { itemSearchMatcher, itemSearchText } from "@hype/contracts/item-search";
import { StoreItemModel } from "@hype/db";

import {
	cleanItemDescription,
	isGiftCard,
	type StoreItemLean,
	shopPriceOf,
} from "../commerce/items";
import { isInShopNow, isOnSaleNow } from "../commerce/sale-window";
import { itemImageUrl } from "../inventory/catalog";
import { catalogBriefs } from "../item-catalog";
import { listingOverview, resolveStoreItem } from "../market/listing-views";
import { itemSummary } from "../market/sales";
import type { ItemLookup } from "./world-schemas";

/** Other names that matched, so the asker can narrow the search. */
const ALSO = 5;

const ID_RE = /^(?:[a-f0-9]{24}|\d{1,12})$/i;

async function find(query: string) {
	if (ID_RE.test(query)) {
		const item = await resolveStoreItem(query);
		if (item) {
			return { also: [], item };
		}
	}
	// All of the public catalog, so what no trade may ask for too (#3898).
	const matches = itemSearchMatcher(query);
	const found = (await catalogBriefs())
		.filter((item) => matches(itemSearchText(item)))
		.sort((a, b) => a.name.localeCompare(b.name));
	const wanted = query.toLowerCase();
	// An exact name wins, however many names contain the words (#3897).
	const best = found.find((i) => i.name.toLowerCase() === wanted) ?? found[0];
	return {
		also: found
			.filter((i) => i !== best)
			.map((i) => i.name)
			.slice(0, ALSO),
		item: best ? await resolveStoreItem(best.id) : null,
	};
}

/**
 * What the shop charges for an item now, a sale taken off, in credits (cents);
 * null when the shop does not sell it now or sells it for gems.
 */
async function shopPriceNow(id: string): Promise<number | null> {
	const item = await StoreItemModel.findById(id).lean<StoreItemLean>();
	if (item && isGiftCard(item) && isOnSaleNow(item)) {
		return item.price ?? null; // sold on its own page, never in a sale
	}
	if (!(item && isInShopNow(item))) {
		return null;
	}
	const { currency, price } = shopPriceOf(item);
	return currency === "credits" ? price : null;
}

/** An item by name or id, with its market: lowest listing, sales, buy orders. */
export async function itemView(query: string): Promise<ItemLookup> {
	const { also, item } = await find(query);
	if (!item) {
		return { status: "not_found" };
	}
	const [market, groups, shopPrice] = await Promise.all([
		itemSummary(item.id),
		listingOverview(),
		shopPriceNow(item.id),
	]);
	const listed = groups.find((g) => g.item.id === item.id);
	// Without those that ask for items: the lowest price leaves them out too.
	const listings = (listed?.count ?? 0) - (listed?.forItems ?? 0);
	return {
		also,
		item: {
			// Legacy rows keep escaped `\n`: real line breaks, as on the shop (#1257).
			description: cleanItemDescription(item.description),
			id: item.id,
			image: itemImageUrl(item.image) || null,
			name: item.name,
			quality: item.quality,
			shopPrice,
			type: item.type,
		},
		market: { ...market, listings },
		status: "ok",
	};
}
