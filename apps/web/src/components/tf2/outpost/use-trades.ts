"use client";

// The Outpost's lists and its one-trade read, through Engineer's lib/tf2
// trading module. Every list pages by cursor.

import type { CursorPage } from "@hype/contracts/pagination";
import type {
	Listing,
	ListingSide,
	PostState,
} from "@hype/contracts/tf2-trading";
import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import { getTrade, listTrades, myTrades } from "@/lib/tf2/trading";

export const OUTPOST_KEY = ["tf2", "outpost"] as const;
export const TRADES_KEY = [...OUTPOST_KEY, "trades"] as const;

export interface TradeSearch {
	q: string;
	side: ListingSide;
}

const nextCursor = <T>(page: CursorPage<T>) => page.nextCursor;

/** Every row of the pages loaded so far. */
export function rowsOf<T>(
	data: InfiniteData<CursorPage<T>> | undefined
): readonly T[] {
	return data?.pages.flatMap((page) => page.items) ?? [];
}

/** Open trades, last bumped first, searched by item name on one side. */
export function useOpenTrades(search: TradeSearch) {
	const q = search.q.trim();
	return useInfiniteQuery({
		getNextPageParam: nextCursor<Listing>,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			listTrades({
				cursor: pageParam ?? undefined,
				q: q || undefined,
				// The side only means something next to an item search.
				side: q ? search.side : undefined,
			}),
		queryKey: [...TRADES_KEY, "open", q, q ? search.side : "any"],
	});
}

/** The signed-in trader's own trades, hidden ones included. */
export function useMyTrades(state: PostState, enabled: boolean) {
	return useInfiniteQuery({
		enabled,
		getNextPageParam: nextCursor<Listing>,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			myTrades({ cursor: pageParam ?? undefined, state }),
		queryKey: [...TRADES_KEY, "mine", state],
	});
}

export const tradeKey = (id: string) => [...TRADES_KEY, "one", id] as const;

export function useTrade(id: string) {
	return useQuery({
		enabled: Boolean(id),
		queryFn: () => getTrade(id),
		queryKey: tradeKey(id),
		retry: false,
	});
}

/** After a trade changed (posted, bumped, closed): every list reads again. */
export function refreshTrades(client: QueryClient) {
	return client.invalidateQueries({ queryKey: TRADES_KEY });
}
