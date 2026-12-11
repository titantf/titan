"use client";

import type { SiteAlerts } from "@hype/contracts/admin";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";

/**
 * The public site alerts, one query for every slot that shows them (the
 * corner pill, the right column's rail). `initial` is the copy the site
 * layout fetched on the server for the first HTML.
 */
export function useSiteAlertsQuery(initial?: SiteAlerts | null) {
	return useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<SiteAlerts>("/api/admin/alerts"),
		queryKey: ["admin", "alerts", "public"],
		staleTime: 60_000,
	});
}
