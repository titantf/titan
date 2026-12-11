"use client";

import type { DropsPage, DropsSummary } from "@hype/contracts/item-history";
import { DROP_FEED_DAYS } from "@hype/contracts/item-history-limits";
import { useQuery } from "@tanstack/react-query";
import { useSearchParams } from "next/navigation";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { useFeatureSwitches } from "@/hooks/use-feature-switches";
import { api } from "@/lib/api-client";
import { livePoll } from "@/lib/query-policy";

import { SerialLookup } from "../history/serial-lookup";
import { ITEMS_KEY } from "../query-keys";
import type { DropFilters } from "./drop-text";
import { DROPS_SUMMARY_PATH, dropsHref, parseDropFilters } from "./drop-text";
import { DropsFilters } from "./drops-filters";
import { DropsRiver } from "./drops-river";
import { DropsSummaryPanel } from "./drops-summary";

/** The summary changes slowly (the API caches it for 15 seconds). */
const SUMMARY_POLL_MS = 60_000;

/**
 * `/drops`: what players found by luck or play. `page` and `summary` are
 * the server's reads for the filters of the URL it rendered (`served`).
 * A filter change rewrites the URL in place and the list reads its own
 * first page, so the summary and the scroll position stay where they are.
 * The serial lookup opens /item/<serial>, a 404 while the API holds item
 * history off, so it shows only with the items switch on.
 */
export function DropsView({
	served,
	page,
	summary: initialSummary,
}: {
	served: DropFilters;
	page: DropsPage;
	summary: DropsSummary;
}) {
	const params = useSearchParams();
	const { items: historyOn } = useFeatureSwitches();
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
			<PageHeader
				className="pb-0"
				description={`Items players found by luck or play: drops on the servers, unboxes, crafts and rewards. Rows stay for ${DROP_FEED_DAYS} days.`}
				title="Recent drops"
			/>
			<DropsSummaryPanel summary={summary} />
			<section aria-labelledby="drops-latest-title" className="space-y-3">
				<h2
					className="font-display text-2xl leading-none font-extrabold uppercase"
					id="drops-latest-title"
				>
					Latest finds
				</h2>
				<DropsFilters filters={filters} onFilters={setFilters} />
				<DropsRiver
					filters={filters}
					initial={view === dropsHref(served) ? page : undefined}
					key={view}
					onFilters={setFilters}
				/>
			</section>
			{historyOn ? (
				<section className="bg-card rounded-3xl p-4 sm:p-6">
					<SerialLookup />
				</section>
			) : null}
		</PageContainer>
	);
}
