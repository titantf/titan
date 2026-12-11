// A browse query's item search: its item filter, plus the defindexes its
// name words stand for. Names are looked up in the catalog (the same search
// the item picker uses) and the posts are then filtered by defindex, which
// every item path of the post collection is indexed on.

import type { ItemFilter } from "@hype/contracts/tf2-trading/item-spec";

import type { TradingDeps } from "../deps";
import type { ItemSearch } from "./spec-query";
import { pickItemFilter } from "./spec-query";

export async function resolveSearch(
	deps: TradingDeps,
	query: ItemFilter & { q?: string }
): Promise<ItemSearch> {
	const filter = pickItemFilter(query);
	if (!query.q) {
		return { filter };
	}
	const catalog = await deps.catalog();
	return { defindexes: catalog.defindexesByName(query.q), filter };
}
