"use client";

import type {
	StaffNewsList,
	StaffNewsStatus,
} from "@hype/contracts/staff-events-news";
import { STAFF_NEWS_DEFAULT_SORT } from "@hype/contracts/staff-events-news";
import { Button } from "@hype/ui/components/button";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MegaphoneIcon, PlusIcon, SearchXIcon } from "lucide-react";
import type { ReactNode } from "react";

import { api } from "@/lib/api-client";
import type { FilterOption } from "../kit/controls";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { EmptyState, Panel } from "../kit/surface";
import { pageOf } from "../kit/use-url-filters";
import type { NewsEditor } from "./in-game-news-dialog";
import { GAME_NEWS_KEY, InGameNewsDialog } from "./in-game-news-dialog";
import { InGameNewsRow } from "./in-game-news-row";
import { ListError, ListSkeleton } from "./list-state";
import type { NewsFilters, SetNewsFilters } from "./news-filters";
import { NEWS_SORT_OPTIONS, newsSortOf } from "./news-filters";
import { useSearchText } from "./use-search";

const LIMIT = 25;

const STATES: { label: string; value: StaffNewsStatus }[] = [
	{ label: "Live", value: "live" },
	{ label: "Scheduled", value: "scheduled" },
	{ label: "Ended", value: "ended" },
	{ label: "All", value: "all" },
];

const isStatus = (value: string): value is StaffNewsStatus =>
	STATES.some((s) => s.value === value);

const EMPTY: Record<StaffNewsStatus, { hint: string; title: string }> = {
	all: {
		hint: "Write the first entry. Players read it in the in-game news menu.",
		title: "No in-game news yet",
	},
	ended: {
		hint: "News moves here when its To time has passed. You can run it again from here.",
		title: "Nothing has ended",
	},
	live: {
		hint: "Players see no news in game right now. Create an entry or check what is scheduled.",
		title: "Nothing is live",
	},
	scheduled: {
		hint: "News with a From time in the future waits here until it starts.",
		title: "Nothing is scheduled",
	},
};

/**
 * In-game news: what the game servers show in their news menu, by state,
 * searched by title and message. Mods and up create, edit, end, re-run and
 * delete. The dialog is opened by the page's "New in-game news" button
 * (`editor`) and by the row actions.
 */
export function InGameNews({
	editor,
	filters,
	onEditor,
	setFilters,
}: {
	editor: NewsEditor | null;
	filters: NewsFilters;
	onEditor: (editor: NewsEditor | null) => void;
	setFilters: SetNewsFilters;
}) {
	const status: StaffNewsStatus = isStatus(filters.state)
		? filters.state
		: "all";
	const page = pageOf(filters.page);
	const asked = newsSortOf(filters.sort);
	const [search, setSearch] = useSearchText(filters.q, (q) =>
		setFilters({ q })
	);

	const query = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffNewsList>("/api/servers/admin/news", {
				limit: LIMIT,
				page,
				q: filters.q || undefined,
				sort: asked ?? undefined,
				status,
			}),
		queryKey: [...GAME_NEWS_KEY, status, filters.q, asked, page],
		// States change with the clock: keep "Live" and "Scheduled" honest.
		refetchInterval: 60_000,
	});
	const { data } = query;
	const options: FilterOption<StaffNewsStatus>[] = STATES.map((s) => ({
		...s,
		count: data?.counts[s.value],
	}));
	const fallback = STAFF_NEWS_DEFAULT_SORT[status];

	let body: ReactNode;
	if (!data) {
		body = query.isError ? (
			<ListError
				error={query.error}
				onRetry={() => query.refetch()}
				title="Could not load the in-game news"
			/>
		) : (
			<ListSkeleton rows={4} />
		);
	} else if (data.items.length === 0 && filters.q) {
		body = (
			<EmptyState
				action={
					<Button onClick={() => setSearch("")} size="sm" variant="secondary">
						Clear search
					</Button>
				}
				hint="The search looks in the title and the message. Try another state, or clear the search."
				icon={SearchXIcon}
				title={`No news contains “${filters.q}” here`}
			/>
		);
	} else if (data.items.length === 0) {
		body = (
			<EmptyState
				action={
					status === "ended" ? null : (
						<Button
							onClick={() => onEditor({ mode: "new" })}
							size="sm"
							variant="secondary"
						>
							<PlusIcon aria-hidden /> New in-game news
						</Button>
					)
				}
				hint={EMPTY[status].hint}
				icon={MegaphoneIcon}
				title={EMPTY[status].title}
			/>
		);
	} else {
		body = (
			<>
				<Panel flush>
					<Table aria-label="In-game news">
						<TableHeader>
							<TableRow>
								<TableHead className="pl-3">News</TableHead>
								<TableHead className="hidden md:table-cell">
									From (UTC)
								</TableHead>
								<TableHead className="hidden md:table-cell">To (UTC)</TableHead>
								<TableHead>State</TableHead>
								<TableHead className="hidden lg:table-cell">
									Created by
								</TableHead>
								<TableHead className="pr-3">
									<span className="sr-only">Actions</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{data.items.map((row) => (
								<InGameNewsRow key={row.id} onEdit={onEditor} row={row} />
							))}
						</TableBody>
					</Table>
				</Panel>
				<Pager
					limit={data.limit}
					noun="news item"
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			</>
		);
	}

	return (
		<>
			<FilterBar>
				<SearchField
					label="Search in-game news"
					onChange={setSearch}
					placeholder="Search title and message"
					value={search}
				/>
				<FilterChips
					label="State"
					onChange={(state) => setFilters({ state })}
					options={options}
					value={status}
				/>
				<SortSelect
					onChange={(sort) =>
						// The default order of the state stays out of the address.
						setFilters({ sort: sort === fallback ? "" : sort })
					}
					options={NEWS_SORT_OPTIONS}
					value={asked ?? fallback}
				/>
			</FilterBar>
			{body}
			<InGameNewsDialog editor={editor} onClose={() => onEditor(null)} />
		</>
	);
}
