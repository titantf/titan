// The live data each merchant talks about: the same queries, under the same
// keys, as the page he stands on. They only watch the cache: the page's own
// query fetches and polls, so a merchant adds no request and no payload.

import type { ContractsHub } from "@hype/contracts/contracts-hub";
import type { MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyPage } from "@hype/contracts/supply";
import { useQuery } from "@tanstack/react-query";

import type { ExchangeOverview } from "@/components/commerce/types";
import { fetchPulse } from "@/components/market/browse/market-api";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";
import { CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";

/** Never stale for this observer: it refetches nothing by itself. */
const WATCH = { retry: false, staleTime: Number.POSITIVE_INFINITY } as const;

/** The Supply Store page (`SUPPLY_PAGE_KEY` of components/supply/hooks.ts). */
export function useSupplyFeed(): SupplyPage | undefined {
	return useQuery({
		...WATCH,
		queryFn: () => api.get<SupplyPage>("/api/commerce/supply"),
		queryKey: ["commerce", "supply", "page"],
	}).data;
}

/** The market pulse, as the Marketplace list reads it. */
export function useMarketFeed(): MarketPulse | undefined {
	return useQuery({
		...WATCH,
		queryFn: fetchPulse,
		queryKey: [...MARKET_KEY, "pulse"],
	}).data;
}

/** The contracts hub, as the hub page reads it. */
export function useContractsFeed(): ContractsHub | undefined {
	return useQuery({
		...WATCH,
		queryFn: () => api.get<ContractsHub>("/api/progression/hub"),
		queryKey: CONTRACTS_HUB_KEY,
	}).data;
}

/**
 * The Bank, as its page reads it. Never asks by itself: a visitor's page has
 * no such query, and the endpoint needs a signed-in player.
 */
export function useBankFeed(): ExchangeOverview | undefined {
	return useQuery({
		...WATCH,
		enabled: false,
		queryFn: () => api.get<ExchangeOverview>("/api/commerce/exchange"),
		queryKey: ["commerce", "exchange"],
	}).data;
}
