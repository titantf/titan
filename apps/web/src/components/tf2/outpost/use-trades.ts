"use client";

// The Outpost's lists and its one-trade read, through Engineer's lib/tf2
// trading module. Every list pages by cursor.

import type { CursorPage } from "@hype/contracts/pagination";
import type { Wear } from "@hype/contracts/tf2-items/skin";
import type {
	Listing,
	ListingSide,
	PostState,
	Quality,
} from "@hype/contracts/tf2-trading";
import {
	type InfiniteData,
	type QueryClient,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";

import { changeRows } from "@/lib/instant-save";
import {
	getTrade,
	itemAttributes,
	listTrades,
	myTrades,
	tradeUsage,
} from "@/lib/tf2/trading";

import { hasLook } from "./outpost-address";

export const OUTPOST_KEY = ["tf2", "outpost"] as const;
export const TRADES_KEY = [...OUTPOST_KEY, "trades"] as const;

export interface TradeSearch {
	/** An unusual effect by id; null for any. */
	effect: number | null;
	q: string;
	quality: Quality | "";
	side: ListingSide;
	/** A weapon skin by id; null for any. */
	skin: number | null;
	wear: Wear | null;
}

const nextCursor = <T>(page: CursorPage<T>) => page.nextCursor;

/** Every row of the pages loaded so far. */
export function rowsOf<T>(
	data: InfiniteData<CursorPage<T>> | undefined
): readonly T[] {
	return data?.pages.flatMap((page) => page.items) ?? [];
}

/** The unusual effects, by name. */
export function useEffects() {
	return useQuery({
		queryFn: itemAttributes,
		queryKey: [...OUTPOST_KEY, "attributes"],
		select: (attributes) => attributes.effects,
		staleTime: 60 * 60_000,
	});
}

/** What a search asks the server for. */
function askedFor(search: TradeSearch) {
	const q = search.q.trim();
	// The side only means something next to an item search.
	return { q, side: q || hasLook(search) ? search.side : undefined };
}

export function openTradesKey(search: TradeSearch) {
	const { effect, quality, skin, wear } = search;
	const { q, side } = askedFor(search);
	return [
		...TRADES_KEY,
		"open",
		{ effect, q, quality, side: side ?? "any", skin, wear },
	] as const;
}

/** Open trades, last bumped first, searched by item on one side. */
export function useOpenTrades(search: TradeSearch) {
	const { effect, quality, skin, wear } = search;
	const { q, side } = askedFor(search);
	return useInfiniteQuery({
		getNextPageParam: nextCursor<Listing>,
		initialPageParam: undefined as string | undefined,
		queryFn: ({ pageParam }) =>
			listTrades({
				cursor: pageParam ?? undefined,
				effect: effect ?? undefined,
				q: q || undefined,
				quality: quality || undefined,
				side,
				skin: skin ?? undefined,
				wear: wear ?? undefined,
			}),
		queryKey: openTradesKey(search),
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

/** Your open trades against the limit, and whether you have Titan+. */
export function useTradeUsage() {
	return useQuery({
		queryFn: tradeUsage,
		queryKey: [...TRADES_KEY, "usage"],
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

/** Your trade as the server has it now, on its page and in your lists. */
export function showTrade(client: QueryClient, trade: Listing) {
	client.setQueryData<Listing>(tradeKey(trade.id), (old) => old && trade);
	client.setQueriesData<unknown>(
		{ queryKey: [...TRADES_KEY, "mine"] },
		(old: unknown) =>
			changeRows<Listing, unknown>(
				old,
				(row) => row.id === trade.id,
				() => trade
			)
	);
}

/**
 * After a trade changed (posted, bumped, closed): every list reads again.
 * Nothing waits for it.
 */
export function refreshTrades(client: QueryClient) {
	client.invalidateQueries({ queryKey: TRADES_KEY });
}
