"use client";

import type { BrowsePage } from "@hype/contracts/market-browse";
import { Button } from "@hype/ui/components/button";
import type { UseQueryResult } from "@tanstack/react-query";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { SlidersHorizontalIcon } from "lucide-react";
import dynamic from "next/dynamic";
import type { ReactNode } from "react";
import { useRef, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { scrollBehavior } from "@/lib/a11y";
import { countLabel } from "@/lib/format";

import { MARKET_KEY } from "../use-market-action";
import type { MarketFilters } from "./filters";
import { activeFilterCount, browseApiQuery, isFiltered } from "./filters";
import { fetchBrowse } from "./market-api";
import { FilterControls, SortSelect } from "./market-filters";
import { GridBody } from "./market-grid-parts";
import { PhoneBar } from "./phone-bar";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("./filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

/** "128 items", or 'for "hat"' behind it while a search is on. */
function resultWords(total: number, q: string): string {
	const count = countLabel(total, "item");
	return q ? `${count} for "${q}"` : count;
}

/**
 * The grid of the market: one card per item with active listings, with the
 * filters and the sort above it. Everything is asked from
 * GET /api/market/browse; nothing is filtered in the browser. On a phone the
 * filters open in a sheet from the bar that stays on screen, next to
 * `phoneAction` (the Sell button).
 */
export function MarketGrid({
	filters,
	initialFilters,
	initialPage,
	signedIn,
	onChange,
	onClear,
	onSell,
	phoneAction,
}: {
	filters: MarketFilters;
	/** The filters `initialPage` was fetched for on the server. */
	initialFilters: MarketFilters;
	initialPage?: BrowsePage;
	signedIn: boolean;
	onChange: (patch: Partial<MarketFilters>) => void;
	onClear: () => void;
	onSell: () => void;
	phoneAction: ReactNode;
}) {
	const [sheetOpen, setSheetOpen] = useState(false);
	const sheetMounted = useOpenedOnce(sheetOpen);
	const top = useRef<HTMLElement>(null);
	const query = browseApiQuery(filters, { signedIn });
	const seeded =
		JSON.stringify(query) ===
		JSON.stringify(browseApiQuery(initialFilters, { signedIn }));
	const { data, error, isPending, isPlaceholderData, refetch } = useQuery({
		initialData: seeded ? initialPage : undefined,
		placeholderData: keepPreviousData,
		queryFn: () => fetchBrowse(query),
		queryKey: [...MARKET_KEY, "browse", query],
		// `initialData` is optional: the result can still be pending.
	}) as UseQueryResult<BrowsePage>;

	// A filter change starts again at page 1; only the pager keeps the rest.
	const change = (patch: Partial<MarketFilters>) =>
		onChange({ page: 1, ...patch });
	const toPage = (page: number) => {
		onChange({ page });
		top.current?.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
	};
	const active = activeFilterCount(filters);
	const controls = {
		facets: data?.facets,
		filters,
		onChange: change,
		signedIn,
	};
	const total = data?.total;

	return (
		<section aria-label="Items for sale" className="scroll-mt-16" ref={top}>
			<PhoneBar action={phoneAction}>
				<Button onClick={() => setSheetOpen(true)} variant="outline">
					<SlidersHorizontalIcon data-icon="inline-start" />
					{active > 0 ? `Filters (${active})` : "Filters"}
				</Button>
				<div className="min-w-0 flex-1">
					<SortSelect
						onChange={(sort) => change({ sort })}
						sort={filters.sort}
					/>
				</div>
			</PhoneBar>
			<div className="bg-card hidden rounded-2xl p-3 md:block">
				<FilterControls {...controls} />
			</div>
			<div className="flex min-h-10 flex-wrap items-center justify-between gap-2 py-3">
				<p className="text-muted-foreground text-sm" role="status">
					{isPending ? "Loading the market" : null}
					{total === undefined ? null : resultWords(total, filters.q)}
				</p>
				<div className="flex items-center gap-2">
					{isFiltered(filters) ? (
						<Button onClick={onClear} size="sm" variant="ghost">
							Clear filters
						</Button>
					) : null}
					<div className="hidden w-48 md:block">
						<SortSelect
							onChange={(sort) => change({ sort })}
							sort={filters.sort}
						/>
					</div>
				</div>
			</div>
			<GridBody
				data={data}
				error={error}
				filters={filters}
				loading={isPending}
				onClear={onClear}
				onPage={toPage}
				onRetry={() => refetch()}
				onSell={onSell}
				signedIn={signedIn}
				stale={isPlaceholderData}
			/>
			{sheetMounted ? (
				<FilterSheet
					controls={controls}
					onClear={onClear}
					onOpenChange={setSheetOpen}
					open={sheetOpen}
					total={total}
				/>
			) : null}
		</section>
	);
}
