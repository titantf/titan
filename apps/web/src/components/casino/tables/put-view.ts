import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Shows the table that came back with a bet, a cash-out or a purchase. A read
 * that is on its way may be from before it and would take the bet off the page
 * again: it is stopped and asked anew, as it may also bring something newer.
 */
export function putView(
	queryClient: QueryClient,
	queryKey: QueryKey,
	view: unknown
): void {
	const filters = { exact: true, queryKey };
	const asking = queryClient.isFetching(filters) > 0;
	queryClient.setQueryData(queryKey, view);
	if (asking) {
		queryClient.invalidateQueries(filters);
	}
}
