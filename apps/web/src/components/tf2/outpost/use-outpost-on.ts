"use client";

// Whether the server has the Outpost switched on (TF2_TRADING_API_ENABLED).
// While it is off every board route answers 404, so the Marketplace hides the
// tab and an old /market?tab=tf2 link says the board is closed instead.

import { useQuery } from "@tanstack/react-query";

import { tradingStatus } from "@/lib/tf2/trading";

import { OUTPOST_KEY } from "./use-trades";

export const OUTPOST_STATUS_KEY = [...OUTPOST_KEY, "status"] as const;

/** True when on, false when off, undefined while the answer is on its way. */
export function useOutpostOn(): boolean | undefined {
	const status = useQuery({
		queryFn: tradingStatus,
		queryKey: OUTPOST_STATUS_KEY,
		retry: 1,
		staleTime: 5 * 60_000,
	});
	if (status.data) {
		return status.data.enabled;
	}
	// A failed read counts as off: the board's own routes would fail the same way.
	return status.isError ? false : undefined;
}
