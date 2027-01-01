import type { QueryClient, QueryKey } from "@tanstack/react-query";

/** The server's time in a view; NaN for a view without one. */
const timeOf = (view: unknown): number =>
	Date.parse((view as { now?: string } | undefined)?.now ?? "");

/**
 * Shows the table that came back with a bet, a cash-out or a purchase. A read
 * that is on its way may be from before it and would take the bet off the page
 * again: it is stopped and asked anew, as it may also bring something newer.
 *
 * A bet that is sent again can get the answer of its first try, with the table
 * and the clock of that moment. What the page shows is newer then, so it stays
 * and is asked anew (#6528).
 */
export function putView(
	queryClient: QueryClient,
	queryKey: QueryKey,
	view: unknown
): void {
	const filters = { exact: true, queryKey };
	const asking = queryClient.isFetching(filters) > 0;
	const late = timeOf(view) < timeOf(queryClient.getQueryData(queryKey));
	if (!late) {
		queryClient.setQueryData(queryKey, view);
	}
	if (asking || late) {
		queryClient.invalidateQueries(filters);
	}
}
