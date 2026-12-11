"use client";

import type {
	StaffEventList,
	StaffEventSort,
	StaffEventStatus,
} from "@hype/contracts/staff-events-news";
import {
	STAFF_EVENT_DEFAULT_SORT,
	STAFF_EVENT_SORTS,
} from "@hype/contracts/staff-events-news";
import { Button, buttonVariants } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { CalendarIcon, PlusIcon, SearchXIcon, XIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import type { FilterOption } from "../kit/controls";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { StatusPill } from "../kit/status-pill";
import { EmptyState, Panel, StaffPage } from "../kit/surface";
import { pageOf, useUrlFilters } from "../kit/use-url-filters";
import { ListError, ListSkeleton } from "../news/list-state";
import { ToggleChip } from "../news/toggle-chip";
import { useSearchText } from "../news/use-search";
import { EVENTS_KEY } from "./event-actions";
import { EventRow } from "./event-row";

const LIMIT = 25;

/**
 * Filters in the address bar. `status` empty = let the server pick (the
 * review queue if it has events, else upcoming); `sort` empty = the default
 * order of the status; `series` "1" = repeating events only; `host` = a user
 * id (set from a row's menu or a link from a player's page).
 */
const DEFAULTS = {
	host: "",
	page: "1",
	q: "",
	series: "",
	sort: "",
	status: "",
};

const STATUSES: { label: string; value: StaffEventStatus }[] = [
	{ label: "Needs review", value: "pending" },
	{ label: "Upcoming", value: "upcoming" },
	{ label: "Past", value: "past" },
	{ label: "Removed", value: "deleted" },
	{ label: "All", value: "all" },
];

const SORTS: { label: string; value: StaffEventSort }[] = [
	{ label: "Start, soonest first", value: "soonest" },
	{ label: "Start, latest first", value: "latest" },
	{ label: "Newest submitted", value: "newest" },
	{ label: "Most going", value: "going" },
];

const USER_ID = /^[a-f0-9]{24}$/iu;

const isStatus = (value: string): value is StaffEventStatus =>
	STATUSES.some((s) => s.value === value);
const sortOf = (value: string): StaffEventSort | null =>
	STAFF_EVENT_SORTS.find((sort) => sort === value) ?? null;

const EMPTY: Record<StaffEventStatus, { hint: string; title: string }> = {
	all: {
		hint: "Events from players and staff are listed here once there are some.",
		title: "No events yet",
	},
	deleted: {
		hint: "Rejected and removed events are kept here, so you can restore them.",
		title: "Nothing was removed",
	},
	past: {
		hint: "Events move here once they have ended.",
		title: "No past events",
	},
	pending: {
		hint: "Events that players submit wait here until staff approve or reject them.",
		title: "Nothing waits for review",
	},
	upcoming: {
		hint: "Create an event, or approve one that waits for review.",
		title: "No upcoming events",
	},
};

const NewEventLink = ({ primary = true }: { primary?: boolean }) => (
	<Link
		className={buttonVariants({ variant: primary ? "default" : "secondary" })}
		href="/events/new"
	>
		<PlusIcon aria-hidden /> New event
	</Link>
);

/** "Host: Nia" with a button that lifts the filter. */
function HostChip({ name, onClear }: { name: string; onClear: () => void }) {
	return (
		<span className="flex h-9 shrink-0 items-center gap-1 rounded-full bg-brand/15 pr-1.5 pl-3.5 font-medium text-brand-text text-sm">
			<span className="max-w-40 truncate">Host: {name}</span>
			<button
				aria-label="Show the events of every host"
				className="flex size-6 items-center justify-center rounded-full outline-none hover:bg-tint-strong focus-visible:ring-2 focus-visible:ring-ring"
				onClick={onClear}
				type="button"
			>
				<XIcon aria-hidden className="size-3.5" />
			</button>
		</span>
	);
}

/** Nothing matches the search, the series toggle or the host filter. */
function NoMatchingEvents({ onClear, q }: { onClear: () => void; q: string }) {
	return (
		<EmptyState
			action={
				<Button onClick={onClear} size="sm" variant="secondary">
					Clear search and filters
				</Button>
			}
			hint="Check the spelling, try another state, or clear the search and the filters."
			icon={SearchXIcon}
			title={
				q
					? `No event title contains “${q}” here`
					: "No event matches these filters here"
			}
		/>
	);
}

/** One page of events. */
function EventsTable({ items }: { items: StaffEventList["items"] }) {
	return (
		<Panel flush>
			<Table aria-label="Events">
				<TableHeader>
					<TableRow>
						<TableHead className="pl-3">Event</TableHead>
						<TableHead className="hidden md:table-cell">Host</TableHead>
						<TableHead className="hidden md:table-cell">When (UTC)</TableHead>
						<TableHead className="hidden text-right md:table-cell">
							RSVPs
						</TableHead>
						<TableHead>State</TableHead>
						<TableHead className="pr-3">
							<span className="sr-only">Actions</span>
						</TableHead>
					</TableRow>
				</TableHeader>
				<TableBody>
					{items.map((row) => (
						<EventRow key={row.id} row={row} />
					))}
				</TableBody>
			</Table>
		</Panel>
	);
}

/** Staff console: every event, by review state and time. Mods and up. */
export function EventsManager() {
	const [filters, setFilters] = useUrlFilters(DEFAULTS);
	const [search, setSearch] = useSearchText(filters.q, (q) =>
		setFilters({ q })
	);
	const requested = isStatus(filters.status) ? filters.status : "auto";
	const page = pageOf(filters.page);
	const asked = sortOf(filters.sort);
	const seriesOnly = filters.series === "1";
	// Anything but a user id in the address is ignored, not sent to fail.
	const host = USER_ID.test(filters.host) ? filters.host : "";

	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffEventList>("/api/events/admin", {
				host: host || undefined,
				limit: LIMIT,
				page,
				q: filters.q || undefined,
				series: seriesOnly ? 1 : undefined,
				sort: asked ?? undefined,
				status: requested,
			}),
		queryKey: [
			...EVENTS_KEY,
			requested,
			filters.q,
			asked,
			seriesOnly,
			host,
			page,
		],
	});
	const { data } = query;
	const shown: StaffEventStatus =
		requested === "auto" ? (data?.status ?? "pending") : requested;
	const options: FilterOption<StaffEventStatus>[] = STATUSES.map((s) => ({
		...s,
		count: data?.counts[s.value],
	}));
	const waiting = data?.counts.pending ?? 0;
	const fallback = STAFF_EVENT_DEFAULT_SORT[shown];
	const narrowed = Boolean(filters.q) || seriesOnly || Boolean(host);

	let body: ReactNode;
	if (!data) {
		body = query.isError ? (
			<ListError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Could not load the events"
			/>
		) : (
			<ListSkeleton />
		);
	} else if (data.items.length === 0 && narrowed) {
		body = (
			<NoMatchingEvents
				onClear={() => {
					setSearch("");
					setFilters({ host: "", q: "", series: "" });
				}}
				q={filters.q}
			/>
		);
	} else if (data.items.length === 0) {
		body = (
			<EmptyState
				action={shown === "upcoming" ? <NewEventLink primary={false} /> : null}
				hint={EMPTY[shown].hint}
				icon={CalendarIcon}
				title={EMPTY[shown].title}
			/>
		);
	} else {
		body = (
			<>
				<EventsTable items={data.items} />
				<Pager
					limit={data.limit}
					noun="event"
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			</>
		);
	}

	return (
		<StaffPage
			actions={<NewEventLink />}
			badge={
				waiting > 0 ? (
					<StatusPill tone="wait">
						{countLabel(waiting, "event")} to review
					</StatusPill>
				) : undefined
			}
			description="Review what players submit and manage what is on the calendar. A repeating event is one row. All times are UTC."
			title="Events"
		>
			<FilterBar>
				<SearchField
					label="Search events by title"
					onChange={setSearch}
					placeholder="Search by title"
					value={search}
				/>
				<FilterChips
					label="Show"
					onChange={(status) => setFilters({ status })}
					options={options}
					value={shown}
				/>
				<ToggleChip
					onChange={(on) => setFilters({ series: on ? "1" : "" })}
					pressed={seriesOnly}
				>
					Series only
				</ToggleChip>
				{host ? (
					<HostChip
						name={data?.host?.name ?? "one player"}
						onClear={() => setFilters({ host: "" })}
					/>
				) : null}
				<SortSelect
					onChange={(sort) =>
						// The default order of the status stays out of the address.
						setFilters({ sort: sort === fallback ? "" : sort })
					}
					options={SORTS}
					value={asked ?? fallback}
				/>
			</FilterBar>
			{body}
		</StaffPage>
	);
}
