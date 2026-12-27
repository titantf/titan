// The catalogue picker of "Sell for items": every catalogue item a listing
// may ask for, searched by name. One bounded read of the catalogue is kept
// in process for a minute and filtered in memory, so typing in the picker
// never runs a text query on the database.
import type { MarketItem } from "@hype/contracts/market";
import { isShownItemType } from "@hype/contracts/shop-categories";
import { StoreItemModel } from "@hype/db";

import { cached } from "../stats/cache";
import { matchesSearch, type ObjectId, toItemView } from "./common";
import { SHOP_PRICE_FIELDS, type ShopPriced } from "./shop-value";
import {
	askBlockReason,
	flagBlockReason,
	isCurrencyLike,
	isFlairLocked,
	type TradableDef,
} from "./tradable";

const CATALOG_TTL_MS = 60_000;
/** Catalogue items one read holds (the shop has a few thousand). */
const CATALOG_MAX = 10_000;
export const WANT_SEARCH_LIMIT = 24;

interface CatalogRow extends ShopPriced, TradableDef {
	_id: ObjectId;
	description?: string;
	image?: string;
	legacyId?: number | string | null;
	name: string;
	quality?: string;
	type?: string;
}

interface CatalogEntry {
	item: MarketItem;
	/** Cannot be traded (its switch is off, #530), so never asked for. */
	untradable: boolean;
}

function catalogEntries(): Promise<CatalogEntry[]> {
	return cached("market:wantable", CATALOG_TTL_MS, async () => {
		const rows = await StoreItemModel.find(
			{},
			{
				description: 1,
				function: 1,
				image: 1,
				isTradable: 1,
				legacyId: 1,
				name: 1,
				...SHOP_PRICE_FIELDS,
				quality: 1,
				type: 1,
			}
		)
			.limit(CATALOG_MAX)
			.lean<CatalogRow[]>();
		return rows
			.filter(
				(row) =>
					isShownItemType(row.type ?? "") &&
					!(isCurrencyLike(row) || isFlairLocked(row) || askBlockReason(row))
			)
			.map((row) => ({
				item: toItemView(row),
				untradable: flagBlockReason(row, "trade") !== null,
			}))
			.sort((a, b) => a.item.name.localeCompare(b.item.name));
	});
}

/**
 * Catalogue items a listing may ask for whose "quality name" contains
 * `search`. `untradable`: also the ones that cannot be traded (a lookup, not
 * a picker).
 */
export async function searchWantable(
	search: string | undefined,
	limit = WANT_SEARCH_LIMIT,
	untradable = false
): Promise<MarketItem[]> {
	const found: MarketItem[] = [];
	for (const entry of await catalogEntries()) {
		const { item } = entry;
		if ((untradable || !entry.untradable) && matchesSearch(item, search)) {
			found.push(item);
			if (found.length >= limit) {
				break;
			}
		}
	}
	return found;
}
