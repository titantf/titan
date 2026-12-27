"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";

import { api } from "@/lib/api-client";

import { INVENTORY_KEY } from "./hooks";
import { isHeldCopy } from "./refresh-inventory";
import type { InspectResult } from "./types";

/** Where the inspect view of one copy is cached. */
export const inspectKey = (id: string | null) =>
	[...INVENTORY_KEY, "item", id] as const;

/**
 * For `enabled` of what a copy's window reads. A copy that was just used up is
 * not read again, whoever refreshes the inventory: the window for a found item
 * and live updates do that on their own (#2199). What was never read is.
 */
export function useCopyReads(id: string | null) {
	const client = useQueryClient();
	return ({ state }: { state: { data: unknown } }): boolean =>
		state.data === undefined || id === null || !isHeldCopy(client, id);
}

/**
 * One inventory copy with all that can be done with it; none without an id.
 * Not `enabled`: only what is loaded already.
 */
export function useInspect(id: string | null, enabled = true) {
	const reads = useCopyReads(id);
	return useQuery({
		enabled: (query) => enabled && Boolean(id) && reads(query),
		queryFn: () => api.get<InspectResult>(`/api/inventory/items/${id}`),
		queryKey: inspectKey(id),
	});
}
