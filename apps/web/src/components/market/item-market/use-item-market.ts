"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";

import type { PriceRange } from "./price-history";
import type {
	Block,
	BuyOrder,
	BuyOrderBook,
	ItemMarketInitial,
	ItemViewerState,
	MarketSummary,
	PlaceBuyOrderBody,
	PriceHistory,
	SaleRecord,
	SellToOrderResult,
} from "./types";

const blockOf = <T>(query: {
	data: T | undefined;
	error: unknown;
	refetch: () => unknown;
}): Block<T> => ({
	data: query.data,
	error: query.error,
	retry: () => {
		query.refetch();
	},
});

/**
 * Everything the item page reads and does beyond its listings: the summary,
 * the price history, recent sales and buy orders (public, cached for a few
 * seconds), what the signed-in viewer can do, and the three actions. After an
 * action of the viewer the public reads get a new `v`, so the browser does
 * not answer from its cache and the page shows the change at once.
 */
export function useItemMarket(
	itemId: string,
	initial: ItemMarketInitial,
	signedIn: boolean
) {
	const base = `/api/market/items/${itemId}`;
	const key = [...MARKET_KEY, "exchange", itemId] as const;
	const version = useRef<string | null>(null);
	const fresh = () => (version.current ? { v: version.current } : {});
	const touch = () => {
		version.current = Date.now().toString(36);
	};
	const [range, setRange] = useState<PriceRange>("7d");

	const summary = useQuery({
		initialData: initial.summary,
		queryFn: () => api.get<MarketSummary>(`${base}/summary`, fresh()),
		queryKey: [...key, "summary"],
	});
	const history = useQuery({
		initialData: range === "7d" ? initial.history : undefined,
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<PriceHistory>(`${base}/history`, { range, ...fresh() }),
		queryKey: [...key, "history", range],
	});
	const sales = useQuery({
		initialData: initial.sales,
		queryFn: () => api.get<{ items: SaleRecord[] }>(`${base}/sales`, fresh()),
		queryKey: [...key, "sales"],
	});
	const book = useQuery({
		initialData: initial.book,
		queryFn: () => api.get<BuyOrderBook>(`${base}/orders`, fresh()),
		queryKey: [...key, "orders"],
	});
	const viewer = useQuery({
		enabled: signedIn,
		queryFn: () => api.get<ItemViewerState>(`${base}/me`),
		queryKey: [...key, "me"],
	});

	const place = useMarketAction(
		(body: PlaceBuyOrderBody, attempt) => {
			touch();
			return api.post<BuyOrder>("/api/market/orders", body, attempt);
		},
		{
			credits: true,
			success: (order) =>
				`Buy order placed. ${formatCredits(order.held)} is held until it fills or you cancel.`,
		}
	);
	const cancel = useMarketAction(
		(orderId: string, attempt) => {
			touch();
			return api.post<BuyOrder>(
				`/api/market/orders/${orderId}/cancel`,
				undefined,
				attempt
			);
		},
		{
			credits: true,
			success: (order) =>
				`Buy order cancelled. ${formatCredits(order.refunded)} is back in your balance.`,
		}
	);
	const sellNow = useMarketAction(
		(body: { inventoryItemId: string; minPrice: number }, attempt) => {
			touch();
			return api.post<SellToOrderResult>(
				"/api/market/orders/sell",
				body,
				attempt
			);
		},
		{
			credits: true,
			success: (sold) =>
				`${sold.label} sold for ${formatCredits(sold.price)}. ${formatCredits(sold.net)} was added to your balance.`,
		}
	);

	return {
		book: blockOf(book),
		cancel,
		history: {
			...blockOf(history),
			loading: history.isPlaceholderData,
			range,
			setRange,
		},
		place,
		sales: blockOf(sales),
		sellNow,
		summary: blockOf(summary),
		/** Buying or trading a listing also changes the public reads. */
		touch,
		viewer: blockOf(viewer),
	};
}
