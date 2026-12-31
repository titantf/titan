"use client";

import type {
	SupplyDropAdmin,
	SupplyDropItemSearch,
} from "@hype/contracts/supply-drop";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toastError } from "@/components/commerce/use-api-error";
import { api } from "@/lib/api-client";
import { storedMeanwhile } from "@/lib/edit-conflict";
import { livePoll } from "@/lib/query-policy";
import { toast } from "@/lib/toast";

/** Staff API of the daily rotation; every write answers with the whole view. */
export const ROTATION_API = "/api/commerce/admin/supply/daily-drop";
export const ROTATION_KEY = [
	"commerce",
	"supply",
	"admin",
	"daily-drop",
] as const;
const ITEMS_KEY = [...ROTATION_KEY, "items"] as const;

/** Settings, pool, plans, today's picks and the last 7 days. */
export function useRotation() {
	return useQuery({
		queryFn: () => api.get<SupplyDropAdmin>(ROTATION_API),
		queryKey: ROTATION_KEY,
		// Picks up the next rotation (the job runs every minute) and sales.
		refetchInterval: livePoll(60_000),
	});
}

/**
 * A write of the rotation: its answer replaces the view, and the offers and
 * the item search (in pool or not) are read again.
 */
export function useRotationWrite<V>(
	send: (vars: V) => Promise<SupplyDropAdmin>,
	done: (vars: V) => string
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: send,
		onError: (error) => {
			if (storedMeanwhile(error)) {
				// "Undo changes" goes back to what somebody else saved.
				queryClient.invalidateQueries({ queryKey: ROTATION_KEY });
			}
			toastError(error);
		},
		onSuccess: (view, vars) => {
			queryClient.setQueryData(ROTATION_KEY, view);
			queryClient.invalidateQueries({ queryKey: ITEMS_KEY });
			queryClient.invalidateQueries({
				queryKey: ["commerce", "supply", "admin", "offers"],
			});
			toast.success(done(vars));
		},
	});
}

/** Items staff can add to the pool, pin or skip (2+ letters). */
export function useDropItemSearch(q: string) {
	return useQuery({
		enabled: q.length >= 2,
		queryFn: () =>
			api.get<SupplyDropItemSearch>(`${ROTATION_API}/items`, { q }),
		queryKey: [...ITEMS_KEY, q],
		staleTime: 30_000,
	});
}
