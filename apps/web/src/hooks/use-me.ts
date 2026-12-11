"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ApiError, api } from "@/lib/api-client";
import { ME_QUERY_KEY } from "@/lib/live/query-keys";
import { livePoll } from "@/lib/query-policy";
import type { Me } from "@/lib/types";

/**
 * Fetch for `ME_QUERY_KEY`. `/api/core/viewer` answers `null` (200) when
 * signed out, so anonymous page views do not log a 401.
 */
export async function fetchMe(): Promise<Me | null> {
	try {
		return await api.get<Me | null>("/api/core/viewer");
	} catch (error) {
		if (error instanceof ApiError && error.status === 401) {
			return null;
		}
		throw error;
	}
}

/**
 * Current user + profile + balances + unread count; `data` is null when signed
 * out. The root layout seeds this query from the server's `getMe()` (see
 * `Providers`), so server HTML and hydration agree on the signed-in state.
 */
export function useMe() {
	return useQuery({
		queryFn: fetchMe,
		queryKey: ME_QUERY_KEY,
		// Live hint `me` keeps balances and the unread badge fresh; this polls
		// only while the live stream is down.
		refetchInterval: livePoll(60_000),
		staleTime: 30_000,
	});
}

/** Call after mutations that change balances / notifications. */
export function useInvalidateMe() {
	const queryClient = useQueryClient();
	return () => queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
}
