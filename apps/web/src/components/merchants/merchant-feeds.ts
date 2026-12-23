// The live data each merchant talks about: the same queries, under the same
// keys, as the page he stands on. They only watch the cache: the page's own
// query fetches and polls, so a merchant adds no request and no payload.

import type { Hub } from "@hype/contracts/challenges";
import type { ContractsHub } from "@hype/contracts/contracts-hub";
import type { MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyPage } from "@hype/contracts/supply";
import type { RunningTeamContracts } from "@hype/contracts/team-contracts";
import { skipToken, useQuery } from "@tanstack/react-query";

import type { ExchangeOverview } from "@/components/commerce/types";
import { fetchPulse } from "@/components/market/browse/market-api";
import { MARKET_KEY } from "@/components/market/use-market-action";
import { api } from "@/lib/api-client";
import { CHALLENGES_HUB_KEY, CONTRACTS_HUB_KEY } from "@/lib/live/query-keys";

import { type HandlerFacts, handlerFactKey } from "./handler-facts";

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

// The Handler stands above every contracts tab, so most of his feeds belong to
// a tab that is not open: none of them ever asks by itself.

/** The contracts hub, as Daily and the Contract market read it. */
export function useContractsFeed(): ContractsHub | undefined {
	return useQuery({
		...WATCH,
		enabled: false,
		queryFn: () => api.get<ContractsHub>("/api/progression/hub"),
		queryKey: CONTRACTS_HUB_KEY,
	}).data;
}

/** The campaigns, as the Campaign tab reads them for a signed-in player. */
export function useCampaignFeed(): Hub | undefined {
	return useQuery({
		...WATCH,
		enabled: false,
		queryFn: () => api.get<Hub>("/api/challenges/hub"),
		queryKey: CHALLENGES_HUB_KEY,
	}).data;
}

/** The running Team Contracts (`QUERY_KEY` of team-contracts-now.tsx). */
export function useTeamFeed(): RunningTeamContracts | undefined {
	return useQuery({
		...WATCH,
		enabled: false,
		queryFn: () =>
			api.get<RunningTeamContracts>("/api/progression/team-contracts"),
		queryKey: ["progression", "team-contracts"],
	}).data;
}

/** What a page without a query of its own left for him, and when. */
export function useHandlerFact<T extends keyof HandlerFacts>(topic: T) {
	const { data, dataUpdatedAt } = useQuery<HandlerFacts[T]>({
		...WATCH,
		queryFn: skipToken,
		queryKey: handlerFactKey(topic),
	});
	return { at: dataUpdatedAt, fact: data };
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
