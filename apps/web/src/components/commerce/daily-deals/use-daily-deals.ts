"use client";

import type {
	DailySaleItemSearch,
	DailySalesAdmin,
} from "@hype/contracts/daily-sales";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { toastError } from "@/components/commerce/use-api-error";
import { api } from "@/lib/api-client";
import { storedMeanwhile } from "@/lib/edit-conflict";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

/** Staff API of the daily deals; every write answers with the whole view. */
export const DEALS_API = "/api/commerce/admin/daily-sales";
const DEALS_KEY = ["commerce", "admin", "daily-sales"] as const;
const ITEMS_KEY = [...DEALS_KEY, "items"] as const;

/** Settings, day plans, today's deals and the last 7 days. */
export function useDailyDeals() {
	return useQuery({
		queryFn: () => api.get<DailySalesAdmin>(DEALS_API),
		queryKey: DEALS_KEY,
		// Picks up the next day's deals: the job runs every minute.
		refetchInterval: livePoll(60_000),
	});
}

/** A write: its answer replaces the view, and the shop's prices are read again. */
export function useDealsWrite<V>(
	send: (vars: V) => Promise<DailySalesAdmin>,
	done: (vars: V) => string
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: send,
		onError: (error) => {
			if (storedMeanwhile(error)) {
				// "Undo changes" goes back to what somebody else saved.
				queryClient.invalidateQueries({ queryKey: DEALS_KEY });
			}
			toastError(error);
		},
		onSuccess: (view, vars) => {
			queryClient.setQueryData(DEALS_KEY, view);
			queryClient.invalidateQueries({ queryKey: ["commerce", "shop"] });
			toast.success(done(vars));
		},
	});
}

/** Items staff can pin or skip (3+ characters of the name). */
export function useDealItemSearch(q: string) {
	return useQuery({
		enabled: q.length >= 3,
		queryFn: () => api.get<DailySaleItemSearch>(`${DEALS_API}/items`, { q }),
		queryKey: [...ITEMS_KEY, q],
		staleTime: 30_000,
	});
}
