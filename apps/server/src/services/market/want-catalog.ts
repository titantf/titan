// The catalogue picker of "Sell for items": every catalogue item a listing
// may ask for, searched by name. One bounded read of the catalogue is kept
// in process for a minute and filtered in memory, so typing in the picker
// never runs a text query on the database.
import type { MarketItem } from "@hype/contracts/market";
import { StoreItemModel } from "@hype/db";

import { cached } from "../stats/cache";
import type { ObjectId } from "./common";
import { matchesSearch, toItemView } from "./common";
import { isCurrencyLike, isFlairLocked } from "./tradable";

const CATALOG_TTL_MS = 60_000;
/** Catalogue items one read holds (the shop has a few thousand). */
const CATALOG_MAX = 10_000;
export const WANT_SEARCH_LIMIT = 24;

interface CatalogRow {
	_id: ObjectId;
	description?: string;
	function?: string | null;
	image?: string;
	legacyId?: number | string | null;
	name: string;
	price?: number;
	quality?: string;
	type?: string;
}

function wantable(): Promise<MarketItem[]> {
	return cached("market:wantable", CATALOG_TTL_MS, async () => {
		const rows = await StoreItemModel.find(
			{},
			{
				description: 1,
				function: 1,
				image: 1,
				legacyId: 1,
				name: 1,
				price: 1,
				quality: 1,
				type: 1,
			}
		)
			.limit(CATALOG_MAX)
			.lean<CatalogRow[]>();
		return rows
			.filter((row) => !(isCurrencyLike(row) || isFlairLocked(row)))
			.map(toItemView)
			.sort((a, b) => a.name.localeCompare(b.name));
	});
}

/** Catalogue items a listing may ask for whose "quality name" contains `search`. */
export async function searchWantable(
	search: string | undefined,
	limit = WANT_SEARCH_LIMIT
): Promise<MarketItem[]> {
	const items = await wantable();
	const found: MarketItem[] = [];
	for (const item of items) {
		if (matchesSearch(item, search)) {
			found.push(item);
			if (found.length >= limit) {
				break;
			}
		}
	}
	return found;
}
