import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** Cached data of every query under the given key prefixes (for rollback). */
export type Snapshot = [QueryKey, unknown][];

/**
 * Cancel in-flight reads under `prefixes` (so they cannot overwrite the
 * optimistic edit) and snapshot their data.
 */
export async function snapshot(
	queryClient: QueryClient,
	prefixes: QueryKey[]
): Promise<Snapshot> {
	await Promise.all(
		prefixes.map((queryKey) => queryClient.cancelQueries({ queryKey }))
	);
	return prefixes.flatMap((queryKey) =>
		queryClient.getQueriesData({ queryKey })
	);
}

/** Put the snapshot back after a failed mutation. */
export function rollback(
	queryClient: QueryClient,
	saved: Snapshot | undefined
): void {
	for (const [queryKey, data] of saved ?? []) {
		queryClient.setQueryData(queryKey, data);
	}
}
