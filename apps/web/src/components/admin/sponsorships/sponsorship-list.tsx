"use client";

// The list of /admin/sponsorships (#1363): sponsor, server, amount, period
// and status, newest first, endless. One that waits is a card to watch and
// answer in place (#2002). Filters stay in the address bar; on a
// phone they open in a sheet from the bottom.
import {
	SPONSORSHIP_STATUS_TEXT,
	type SponsorshipAmountFilter,
	type SponsorshipRow,
	type SponsorshipStatusFilter,
} from "@hype/contracts/admin-sponsorships";
import { Input } from "@hype/ui/components/input";
import { HandCoinsIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useId, useState } from "react";
import { useSearchText } from "@/components/admin/content/use-search-text";
import { FilterChips, SearchField } from "@/components/admin/kit/controls";
import { Person } from "@/components/admin/kit/person";
import { StatusPill } from "@/components/admin/kit/status-pill";
import { EmptyState } from "@/components/admin/kit/surface";
import { useNothingHidden } from "@/components/admin/kit/use-url-filters";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { FiltersButton } from "@/components/site/filters-button";
import { InfiniteEnd } from "@/components/site/infinite-list";
import {
	firstLoadError,
	QueryState,
	SkeletonList,
} from "@/components/site/query-state";

import { SponsorshipCard } from "./sponsorship-card";
import { periodText, STATUS_TONE } from "./sponsorship-text";
import { usePeriodText } from "./use-period-text";
import {
	activeFilters,
	type SponsorshipFilters,
	type SponsorshipPatch,
	useSponsorshipFilters,
	useSponsorshipList,
} from "./use-sponsorships";

/* The phone's filter sheet is a chunk of its own, loaded on first open. */
const FilterSheet = dynamic(
	() => import("@/components/site/filter-sheet").then((m) => m.FilterSheet),
	{ ssr: false }
);

const STATUS_OPTIONS: { label: string; value: SponsorshipStatusFilter }[] = [
	{ label: "All", value: "all" },
	{ label: "Pending", value: "pending" },
	{ label: "Approved", value: "approved" },
	{ label: "Rejected", value: "rejected" },
];

const AMOUNT_OPTIONS: { label: string; value: SponsorshipAmountFilter }[] = [
	{ label: "Any amount", value: "all" },
	{ label: "Paid", value: "paid" },
	{ label: "Not paid", value: "unpaid" },
];

interface ControlsProps {
	filters: SponsorshipFilters;
	/** The text in the period box, ahead of the address while typing. */
	period: string;
	/** The text in the server box, ahead of the address while typing. */
	server: string;
	setFilters: (patch: SponsorshipPatch) => void;
	setPeriod: (text: string) => void;
	setServer: (text: string) => void;
}

/** Status, amount, period and server: in place on a computer, in the sheet on a phone. */
function FilterControls({
	filters,
	period,
	server,
	setFilters,
	setPeriod,
	setServer,
}: ControlsProps) {
	const id = useId();
	return (
		<div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
			<FilterChips
				label="Status"
				onChange={(next) => setFilters({ status: next })}
				options={STATUS_OPTIONS}
				value={filters.status}
			/>
			<FilterChips
				label="Amount"
				onChange={(next) => setFilters({ amount: next })}
				options={AMOUNT_OPTIONS}
				value={filters.amount}
			/>
			<label
				className="flex items-center gap-2 text-sm"
				htmlFor={`${id}-period`}
			>
				<span className="shrink-0 text-muted-foreground">Period</span>
				<Input
					className="h-9 w-44"
					id={`${id}-period`}
					onChange={(e) => setPeriod(e.target.value)}
					placeholder="YYYY-MM"
					type="month"
					value={period}
				/>
			</label>
			<SearchField
				className="sm:max-w-64"
				label="Server"
				onChange={setServer}
				placeholder="Server"
				value={server}
			/>
		</div>
	);
}

function PhoneFilters(props: ControlsProps) {
	const { filters, setFilters, setPeriod, setServer } = props;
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
					onClear={() => {
						setPeriod("");
						setServer("");
						setFilters({ amount: "", period: "", "server-q": "", status: "" });
					}}
					onOpenChange={setOpen}
					open={open}
					showLabel="Show sponsorships"
				>
					<div className="pb-2">
						<FilterControls {...props} />
					</div>
				</FilterSheet>
			) : null}
		</>
	);
}

const COLUMNS =
	"sm:grid sm:grid-cols-[minmax(0,2fr)_minmax(0,1.4fr)_minmax(0,1fr)_6rem_6.5rem] sm:items-center sm:gap-4";

/** One that is decided: a line that opens its page. */
function Row({ row }: { row: SponsorshipRow }) {
	return (
		<Link
			className={`flex flex-col gap-2 rounded-xl bg-card px-4 py-3 outline-none transition-colors hover:bg-tint focus-visible:ring-2 focus-visible:ring-ring ${COLUMNS}`}
			href={`/admin/sponsorships/${row.id}` as Route}
		>
			<Person
				avatar={row.sponsor.avatar}
				name={row.sponsor.name}
				steamId={row.sponsor.steamId}
				sub={row.youtubeHandle ? `@${row.youtubeHandle}` : row.sponsor.steamId}
			/>
			<span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm sm:contents">
				<span className="min-w-0 truncate">
					{row.server || (
						<span className="text-muted-foreground">No server set</span>
					)}
				</span>
				<span
					className={
						row.rewardGems === null
							? "text-muted-foreground tabular-nums"
							: "tabular-nums"
					}
				>
					{row.rewardGems === null ? (
						"Not paid"
					) : (
						<CurrencyAmount amount={row.rewardGems} currency="gems" />
					)}
				</span>
				<span className="text-muted-foreground">{periodText(row.period)}</span>
				<span>
					<StatusPill tone={STATUS_TONE[row.status]}>
						{SPONSORSHIP_STATUS_TEXT[row.status]}
					</StatusPill>
				</span>
			</span>
		</Link>
	);
}

/** Creator sponsorships, newest first, with the issue's five filters. */
export function SponsorshipList() {
	const [filters, setFilters, memory] = useSponsorshipFilters();
	const [sponsor, setSponsor] = useSearchText(filters.sponsor, (next) =>
		setFilters({ sponsor: next })
	);
	const [server, setServer] = useSearchText(filters.server, (next) =>
		setFilters({ "server-q": next })
	);
	const [period, setPeriod] = usePeriodText(filters.period, (next) =>
		setFilters({ period: next })
	);
	const controls = {
		filters,
		period,
		server,
		setFilters,
		setPeriod,
		setServer,
	};
	const { items, query } = useSponsorshipList(filters);
	useNothingHidden(memory, query.isSuccess && items.length === 0);
	const filtered = Boolean(filters.sponsor) || activeFilters(filters) > 0;
	return (
		<div className="space-y-3">
			<div className="flex flex-wrap items-center gap-2">
				<SearchField
					label="Search sponsors"
					onChange={setSponsor}
					placeholder="Sponsor name or SteamID"
					value={sponsor}
				/>
				<PhoneFilters {...controls} />
			</div>
			<div className="hidden sm:block">
				<FilterControls {...controls} />
			</div>
			<QueryState
				empty={
					<EmptyState
						hint={
							filtered
								? "Clear a filter to see more."
								: "Requests from the sponsorship form and the ones staff add show up here."
						}
						icon={HandCoinsIcon}
						title={filtered ? "No sponsorship matches" : "No sponsorships yet"}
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
							{row.status === "pending" ? (
								<SponsorshipCard row={row} />
							) : (
								<Row row={row} />
							)}
						</li>
					))}
				</ul>
			</QueryState>
			<InfiniteEnd
				count={items.length}
				noun="sponsorships"
				query={query}
				skeletonClassName="h-16 rounded-xl"
			/>
		</div>
	);
}
