import type { QueryClient } from "@tanstack/react-query";

import { STAFF_QUEUES_KEY } from "@/components/admin/admin-sidebar";

export const TRADE_BANS_KEY = ["admin", "trade-bans"] as const;

/**
 * After a trade ban is given, changed or its appeal answered: the lists and
 * the counts in the menu, and with `userId` also that player's page.
 */
export const refreshTradeBans = (client: QueryClient, userId?: string) =>
	Promise.all(
		[
			TRADE_BANS_KEY,
			STAFF_QUEUES_KEY,
			...(userId ? [["admin", "user", userId]] : []),
		].map((queryKey) => client.invalidateQueries({ queryKey }))
	);
