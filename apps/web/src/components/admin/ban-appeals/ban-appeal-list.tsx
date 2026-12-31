"use client";

// The list of /admin/ban-appeals (#1629): every appeal in full, to answer in
// place (#2002), newest first, endless. Filters stay in the address bar and
// are remembered in this browser; on a phone they open in a sheet from the
// bottom.
import { Button } from "@hype/ui/components/button";
import { GavelIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useState } from "react";

import { useSearchText } from "@/components/admin/content/use-search-text";
import {
	FilterChips,
	FilterReset,
	SearchField,
} from "@/components/admin/kit/controls";
import { EmptyState } from "@/components/admin/kit/surface";
import { useNothingHidden } from "@/components/admin/kit/use-url-filters";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { AppealCard } from "./ban-appeal-card";
import { DATE_OPTIONS, STATUS_OPTIONS } from "./ban-appeal-text";
import {
	activeFilters,
	type BanAppealFilters,
	type SetBanAppealFilters,
	useBanAppealFilters,
	useBanAppealList,
} from "./use-ban-appeals";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

interface FilterProps {
	filters: BanAppealFilters;
	setFilters: SetBanAppealFilters;
}

/** Status and date: in place on a computer, in the sheet on a phone. */
function FilterControls({ filters, setFilters }: FilterProps) {
	return (
		<div className="flex min-w-0 flex-col gap-2">
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={STATUS_OPTIONS}
				value={filters.status}
			/>
			<FilterChips
				label="Sent"
				onChange={(next) => setFilters({ date: next })}
				options={DATE_OPTIONS}
				value={filters.date}
			/>
		</div>
	);
}

function PhoneFilters({ filters, setFilters }: FilterProps) {
	const [open, setOpen] = useState(false);
	const mounted = useOpenedOnce(open);
	const active = activeFilters(filters);
	return (
		<>
			<FiltersButton
				active={active}
				className="sm:hidden"
				onClick={() => setOpen(true)}
			/>
			{mounted ? (
				<FilterSheet
					canClear={active > 0}
					onClear={() => setFilters({ date: "", status: "" })}
					onOpenChange={setOpen}
					open={open}
					showLabel="Show appeals"
				>
					<div className="pb-2">
						<FilterControls filters={filters} setFilters={setFilters} />
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}

/** Ban appeals, newest first. */
export function BanAppealList({ root }: { root: boolean }) {
	const [filters, setFilters, memory] = useBanAppealFilters();
	const [q, setQ] = useSearchText(filters.q, (next) => setFilters({ q: next }));
	const { items, query } = useBanAppealList(filters);
	useNothingHidden(
		memory,
		query.isSuccess && !query.isPlaceholderData && items.length === 0
	);
	const filtered = Boolean(filters.q) || activeFilters(filters) > 0;
	const showAll = () => {
		setQ("");
		setFilters({ date: "all", q: "", status: "all" });
	};
	return (
		<div className="min-w-0 space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					label="Search ban appeals"
					onChange={setQ}
					placeholder="Player, SteamID or appeal number"
					value={q}
				/>
				<PhoneFilters filters={filters} setFilters={setFilters} />
				{/* On a phone the sheet clears them. */}
				<div className="hidden sm:contents">
					<FilterReset />
				</div>
			</div>
			<div className="hidden sm:block">
				<FilterControls filters={filters} setFilters={setFilters} />
			</div>
			<QueryState
				empty={
					<EmptyState
						action={
							filtered ? (
								<Button onClick={showAll} variant="outline">
									Show all appeals
								</Button>
							) : undefined
						}
						hint={
							filtered
								? "Try another name, number, status or date."
								: "Appeals from the ban page and the ones staff add show up here."
						}
						icon={GavelIcon}
						title={filtered ? "No appeal matches" : "No ban appeals yet"}
					/>
				}
				error={firstLoadError(query)}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={query.refetch}
				skeleton={<SkeletonList className="h-96" count={2} />}
			>
				<ul className="grid grid-cols-1 gap-3">
					{items.map((row) => (
						<li key={row.id}>
							<AppealCard root={root} row={row} />
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="appeals"
				query={query}
				skeletonClassName="h-96 rounded-xl"
			/>
		</div>
	);
}
