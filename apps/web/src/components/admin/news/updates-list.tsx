"use client";

import type {
	StaffUpdateList,
	StaffUpdateStatus,
} from "@hype/contracts/staff-updates";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { MegaphoneIcon, PlusIcon, SearchXIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { useSearchText } from "../content/use-search-text";
import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
} from "../kit/controls";
import { LoadError } from "../kit/load-error";
import { EmptyState, Panel } from "../kit/surface";
import { ListSkeleton } from "./list-state";
import { STAFF_UPDATES_KEY, type UpdateEditor } from "./update-dialog";
import { UpdateRow } from "./update-row";

const LIMIT = 25;

const STATES: { label: string; value: StaffUpdateStatus }[] = [
	{ label: "All", value: "all" },
	{ label: "In game now", value: "game" },
	{ label: "Scheduled", value: "scheduled" },
	{ label: "Hidden", value: "hidden" },
];

const isStatus = (value: string): value is StaffUpdateStatus =>
	STATES.some((s) => s.value === value);

const EMPTY: Record<StaffUpdateStatus, { hint: string; title: string }> = {
	all: {
		hint: "Write the first one. Players see it on the site, in game and in the launcher.",
		title: "No updates yet",
	},
	game: {
		hint: "Edit an update, or write a new one, and switch on “In game”.",
		title: "Nothing shows in game right now",
	},
	hidden: {
		hint: "Drafts and updates you take down wait here.",
		title: "Nothing is hidden",
	},
	scheduled: {
		hint: "An update with a later date waits here until it goes out.",
		title: "Nothing is scheduled",
	},
};

function NoUpdates({
	onClear,
	onNew,
	q,
	status,
}: {
	onClear: () => void;
	onNew: () => void;
	q: string;
	status: StaffUpdateStatus;
}) {
	return q ? (
		<EmptyState
			action={
				<Button onClick={onClear} size="sm" variant="secondary">
					Clear search
				</Button>
			}
			hint="The search looks in the title, the summary and the text. Try another state, or clear the search."
			icon={SearchXIcon}
			title={`No update contains “${q}” here`}
		/>
	) : (
		<EmptyState
			action={
				<Button onClick={onNew} size="sm" variant="secondary">
					<PlusIcon aria-hidden /> New update
				</Button>
			}
			hint={EMPTY[status].hint}
			icon={MegaphoneIcon}
			title={EMPTY[status].title}
		/>
	);
}

/** Every update staff can change, by state and searched. */
export function UpdatesList({
	filters,
	onEditor,
	setFilters,
}: {
	filters: { q: string; state: string };
	onEditor: (editor: UpdateEditor) => void;
	setFilters: (patch: { q?: string; state?: string }) => void;
}) {
	const { q } = filters;
	const status = isStatus(filters.state) ? filters.state : "all";
	const [search, setSearch] = useSearchText(q, (next) =>
		setFilters({ q: next })
	);
	const query = useInfiniteQuery({
		getNextPageParam: (last: StaffUpdateList) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffUpdateList>("/api/updates/admin", {
				limit: LIMIT,
				page: pageParam,
				q: q || undefined,
				status,
			}),
		queryKey: [...STAFF_UPDATES_KEY, status, q],
		// States change with the clock: keep "In game now" and "Scheduled" honest.
		refetchInterval: 60_000,
	});
	const data = query.data?.pages[0];
	const items = uniqueItems(query.data?.pages, (row) => row.id);
	const options: FilterOption<StaffUpdateStatus>[] = STATES.map((s) => ({
		...s,
		count: data?.counts[s.value],
	}));

	let body: ReactNode;
	if (!data) {
		body = query.isError ? (
			<LoadError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Could not load the updates"
			/>
		) : (
			<ListSkeleton />
		);
	} else if (items.length === 0) {
		body = (
			<NoUpdates
				onClear={() => setSearch("")}
				onNew={() => onEditor({ mode: "new" })}
				q={q}
				status={status}
			/>
		);
	} else {
		body = (
			<>
				<Panel flush>
					<Table aria-label="Updates">
						<TableHeader>
							<TableRow>
								<TableHead className="pl-3">Update</TableHead>
								<TableHead className="hidden md:table-cell">Shows on</TableHead>
								<TableHead className="hidden md:table-cell">Date</TableHead>
								<TableHead>State</TableHead>
								<TableHead className="hidden lg:table-cell">
									Written by
								</TableHead>
								<TableHead className="pr-3">
									<span className="sr-only">Actions</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{items.map((row) => (
								<UpdateRow key={row.id} onEdit={onEditor} row={row} />
							))}
						</TableBody>
					</Table>
				</Panel>
				<InfiniteEnd count={items.length} noun="updates" query={query} />
			</>
		);
	}

	return (
		<>
			<FilterBar>
				<SearchField
					label="Search updates"
					onChange={setSearch}
					placeholder="Search title and text"
					value={search}
				/>
				<FilterChips
					label="State"
					onChange={(state) =>
						setFilters({ state: state === "all" ? "" : state })
					}
					options={options}
					value={status}
				/>
			</FilterBar>
			{body}
		</>
	);
}
