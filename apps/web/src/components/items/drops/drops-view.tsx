"use client";

import type {
	DropsPage,
	DropsSummary,
	WeeklyDrops,
} from "@hype/contracts/item-history";
import { DROP_FEED_DAYS } from "@hype/contracts/item-history-limits";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";

import { MarketTabs } from "@/components/market/browse/market-tabs";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { SerialLookup } from "../history/serial-lookup";
import { ITEMS_KEY } from "../query-keys";
import {
	DROPS_SUMMARY_PATH,
	type DropFilters,
	dropsHref,
	parseDropFilters,
} from "./drop-text";
import { DropsFilters } from "./drops-filters";
import { DropsRiver } from "./drops-river";
import { DropsSummaryPanel } from "./drops-summary";
import { WeeklyDropsLine } from "./weekly-drops-line";

/** The summary changes slowly (the API caches it for 15 seconds). */
const SUMMARY_POLL_MS = 60_000;

/**
 * `/drops`: what players found by luck or play, and what they were given.
 * `page` and `summary` are the server's reads for the filters of the URL it
 * rendered (`served`); `weekly` is the signed-in player's own count.
 * A filter change rewrites the URL in place and the list reads its own
 * first page, so the summary and the scroll position stay where they are.
 * The serial lookup above the list opens /item/<serial>.
 */
export function DropsView({
	served,
	page,
	summary: initialSummary,
	weekly,
}: {
	served: DropFilters;
	page: DropsPage;
	summary: DropsSummary;
	weekly?: WeeklyDrops;
}) {
	const params = useSearchParams();
	const filters = parseDropFilters({
		how: params.get("how") ?? undefined,
		quality: params.get("quality") ?? undefined,
	});
	const setFilters = (next: DropFilters) =>
		window.history.replaceState(null, "", dropsHref(next));
	const view = dropsHref(filters);
	const { data: summary } = useQuery({
		initialData: initialSummary,
		queryFn: () => api.get<DropsSummary>(DROPS_SUMMARY_PATH),
		queryKey: [...ITEMS_KEY, "drops-summary"],
		refetchInterval: livePoll(SUMMARY_POLL_MS),
		retry: false,
		staleTime: SUMMARY_POLL_MS,
	});

	return (
		<PageContainer className="space-y-5">
			<MarketTabs />
			<PageHeader
				className="pb-0"
				description={`Items players found by luck or play, and what they were given: drops on the servers, unboxes, crafts, rewards, gifts, giveaway prizes and staff grants. Rows stay for ${DROP_FEED_DAYS} days.`}
				title="Recent drops"
			/>
			<WeeklyDropsLine
				className="rounded-3xl bg-card p-4 sm:px-6"
				initial={weekly}
			/>
			<DropsSummaryPanel summary={summary} />
			{/* Above the list: the list goes on as it is scrolled, so nothing below
			    it can be reached. */}
			<section className="rounded-3xl bg-card p-4 sm:p-6">
				<SerialLookup />
			</section>
			<section aria-labelledby="drops-latest-title" className="space-y-3">
				<h2
					className="font-display font-extrabold text-2xl uppercase leading-none"
					id="drops-latest-title"
				>
					Latest finds
				</h2>
				<RememberedList
					choices="how quality"
					className="space-y-3"
					name="drops"
				>
					<DropsFilters filters={filters} onFilters={setFilters} />
					<DropsRiver
						filters={filters}
						initial={view === dropsHref(served) ? page : undefined}
						key={view}
						onFilters={setFilters}
					/>
				</RememberedList>
			</section>
		</PageContainer>
	);
}
