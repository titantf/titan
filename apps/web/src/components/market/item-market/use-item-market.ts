"use client";

import { useListMemory } from "@hype/ui/hooks/use-list-memory";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useRef } from "react";

import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";

import { PRICE_RANGES, type PriceRange } from "./price-history";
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

/** The time the price history shows, on every item (#2220). */
const HISTORY = defineList<{ range: PriceRange }>("market-price-history", {
	range: oneOf(
		PRICE_RANGES.map(({ value }) => value),
		"7d"
	),
});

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
	const t = useT();
	const base = `/api/market/items/${itemId}`;
	const key = [...MARKET_KEY, "exchange", itemId] as const;
	const version = useRef<string | null>(null);
	const fresh = () => (version.current ? { v: version.current } : {});
	const touch = () => {
		version.current = Date.now().toString(36);
	};
	const { set, values } = useListMemory(HISTORY);
	const { range } = values;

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
		initialData: initial.viewer,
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
				t("Buy order placed. {price} is held until it fills or you cancel.", {
					price: formatCredits(order.held, { unit: true }),
				}),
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
			// A player has one open order per item, so this was the order of any
			// attempt whose answer got lost. The same order again is a new one:
			// with the old key the server would only repeat "placed".
			onSuccess: () => place.forget(),
			success: (order) =>
				t("Buy order cancelled. {price} is back in your balance.", {
					price: formatCredits(order.refunded, { unit: true }),
				}),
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
				t("{label} sold for {price}. {net} was added to your balance.", {
					label: sold.label,
					net: formatCredits(sold.net, { unit: true }),
					price: formatCredits(sold.price, { unit: true }),
				}),
		}
	);

	return {
		book: blockOf(book),
		cancel,
		history: {
			...blockOf(history),
			loading: history.isPlaceholderData,
			range,
			setRange: (next: PriceRange) => set({ range: next }),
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
