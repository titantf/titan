"use client";

import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";

import { api } from "@/lib/api-client";

import type { ExpanderActions } from "./auctions/shelf-parts";
import type { InventoryEntry, MarketShelves } from "./types";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

/** Under the market key, so every market action refreshes it. */
export const SHELVES_KEY = [...MARKET_KEY, "shelves"] as const;

/**
 * The viewer's market stall: shelves, listings on them and the Shelf
 * Expanders they own, with the "Use Shelf Expander" action for
 * `AddShelves` / `ShelfFull`.
 */
export function useShelves(enabled = true) {
	const query = useQuery({
		enabled,
		queryFn: () => api.get<MarketShelves>("/api/market/shelves"),
		queryKey: SHELVES_KEY,
	});
	const use = useMarketAction(
		(entry: InventoryEntry, attempt) =>
			api.post<{ message: string }>(
				`/api/inventory/items/${entry.inventoryItemId}/use`,
				undefined,
				attempt
			),
		{ success: (result) => result.message }
	);
	const { data } = query;
	const expander: ExpanderActions | null = data
		? {
				expanderHref: (data.expanderItemId
					? `/market/${data.expanderItemId}`
					: "/market") as Route,
				expanders: data.expanders,
				onUseExpander: (entry) => use.mutate(entry),
				pending: use.isPending,
			}
		: null;
	return { expander, query, usage: data ?? null };
}
