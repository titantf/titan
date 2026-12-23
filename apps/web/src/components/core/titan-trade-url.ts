"use client";

import { useQuery } from "@tanstack/react-query";
import type { TradeUrl } from "@/components/market/types";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";

/** The key the Trading page reads the link under too. */
export const TRADE_URL_KEY = [...MARKET_KEY, "trade-url"] as const;

/** The parts of your own link, for `titanTradeUrl`. */
export function useTradeUrl() {
	return useQuery({
		queryFn: () => api.get<TradeUrl>("/api/market/trades/url"),
		queryKey: TRADE_URL_KEY,
	});
}

/**
 * The link that starts a trade offer to you (app/(site)/trading/new). The
 * partner is the account's own id, never the SteamID64: the page finds nobody
 * by that one (#1525).
 */
export function titanTradeUrl(origin: string, { partner, secret }: TradeUrl) {
	return `${origin}/trading/new?partner=${partner}&secret=${secret}`;
}
