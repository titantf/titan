"use client";

// The live item counter (owner seq 2119): items that exist now and the
// number of the newest item ever created, from GET /api/stats/items (public,
// shared by every viewer and refreshed every few seconds on the server): two
// tiles on the Statistics page. The Market shows the same two numbers among its
// own (market-header.tsx).
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import { Num } from "@/components/core/num";
import { api } from "@/lib/api-client";
import { formatNumberFull } from "@/lib/format";
import { livePoll } from "@/lib/query-policy";

import { StatTile } from "./stat-tile";

export interface ItemCount {
	at: string;
	latestId: number;
	total: number;
}

/** The server caches the count for 5 s; asking more often shows nothing new. */
const REFRESH_MS = 10_000;

/** The live count; undefined until the first answer. */
export function useItemCount(initial?: ItemCount | null) {
	return useQuery({
		initialData: initial ?? undefined,
		queryFn: () => api.get<ItemCount>("/api/stats/items"),
		queryKey: ["stats", "items"],
		refetchInterval: livePoll(REFRESH_MS),
	}).data;
}

export function ItemCounter({
	className,
	initial,
}: {
	className?: string;
	/** The count read by the page on the server (first paint without a wait). */
	initial?: ItemCount | null;
}) {
	const count = useItemCount(initial);
	return (
		<section
			// No live region: a number that changes every few seconds would
			// interrupt a screen reader all the time.
			aria-label="Live item counter"
			className={cn("grid grid-cols-2 gap-2 sm:max-w-md", className)}
		>
			<StatTile
				icon="items"
				label="Items in existence"
				value={count ? <Num value={count.total} /> : "..."}
			/>
			<StatTile
				icon="bolt"
				label="Latest item number"
				value={count ? `#${formatNumberFull(count.latestId)}` : "..."}
			/>
		</section>
	);
}
