import type { TicketBulkAction } from "@hype/contracts/support-bulk";

/** The choice that takes the assignee off; "" is no choice yet. */
export const NOBODY = "nobody";

/**
 * Whether a bulk action says all it needs. Assigning waits for a choice: who
 * had a ticket cannot be brought back.
 */
export function bulkReady(
	action: TicketBulkAction,
	{ assignee, tag }: { assignee: string; tag: string | null }
): boolean {
	if (action === "assign") {
		return assignee !== "";
	}
	return action !== "tag" || tag !== null;
}
