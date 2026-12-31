import type { BrowsePage } from "@hype/contracts/market-browse";
import { type UseQueryResult, useQueries } from "@tanstack/react-query";

import { MARKET_KEY } from "../use-market-action";
import { fetchBrowse } from "./market-api";

/** The most items the list's route answers for at once. */
const ITEMS_AT_ONCE = 60;

/**
 * The items of a stall, each once, in groups one read can ask for. In the
 * order of the list: its next page adds to the end, so the groups before it
 * stay the same and are not read again.
 */
export function itemGroups(itemIds: readonly string[]): string[][] {
	const ids = [...new Set(itemIds)];
	const groups: string[][] = [];
	for (let at = 0; at < ids.length; at += ITEMS_AT_ONCE) {
		groups.push(ids.slice(at, at + ITEMS_AT_ONCE));
	}
	return groups;
}

const byItem = (reads: UseQueryResult<BrowsePage>[]) =>
	new Map(
		reads.flatMap((read) =>
			(read.data?.items ?? []).map((g) => [g.item.id, g.minPrice] as const)
		)
	);

/** The lowest price of each of these items, by its id, as the reads come in. */
export const useLowestPrices = (itemIds: readonly string[]) =>
	useQueries({
		combine: byItem,
		queries: itemGroups(itemIds).map((ids) => ({
			queryFn: () =>
				fetchBrowse({ items: ids.join(","), limit: ITEMS_AT_ONCE }),
			queryKey: [...MARKET_KEY, "my-market", "lowest", ids],
		})),
	});
