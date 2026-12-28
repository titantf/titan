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

/** Without what cannot be traded (its switch is off, #530). */
function wantableItems(): Promise<MarketItem[]> {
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
					!(
						isCurrencyLike(row) ||
						isFlairLocked(row) ||
						askBlockReason(row) ||
						flagBlockReason(row, "trade")
					)
			)
			.map(toItemView)
			.sort((a, b) => a.name.localeCompare(b.name));
	});
}

/** Catalogue items a listing may ask for whose "quality name" contains `search`. */
export async function searchWantable(
	search: string | undefined,
	limit = WANT_SEARCH_LIMIT
): Promise<MarketItem[]> {
	const found: MarketItem[] = [];
	for (const item of await wantableItems()) {
		if (matchesSearch(item, search)) {
			found.push(item);
			if (found.length >= limit) {
				break;
			}
		}
	}
	return found;
}
