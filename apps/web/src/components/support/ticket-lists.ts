import type { QueryClient } from "@tanstack/react-query";

const TICKET_LISTS_KEY = ["support", "tickets"] as const;

/** The viewer's own requests on /tickets. */
export const MY_TICKETS_KEY = [...TICKET_LISTS_KEY, "mine"] as const;

/** The staff ticket queues. */
export const STAFF_TICKETS_KEY = [...TICKET_LISTS_KEY, "admin"] as const;

/**
 * A ticket was answered or closed: the ticket lists the viewer came from are
 * read again when they show next (#6200), and `staleKey`, the page's own data.
 */
export function ticketChanged(
	queryClient: QueryClient,
	staleKey?: readonly string[]
) {
	queryClient.invalidateQueries({ queryKey: TICKET_LISTS_KEY });
	if (staleKey) {
		queryClient.invalidateQueries({ queryKey: staleKey });
	}
}
