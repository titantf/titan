"use client";

import type {
	StaffThreadPage,
	StaffThreadRow,
	StaffThreadSort,
	StaffThreadStateFilter,
} from "@hype/contracts/staff-content";
import {
	STAFF_THREAD_SORTS,
	STAFF_THREAD_STATES,
} from "@hype/contracts/staff-content";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MessagesSquareIcon } from "lucide-react";
import { useState } from "react";

import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";

import { AuthorFilterChip, ListError, ListSkeleton } from "../content/parts";
import { useSearchText } from "../content/use-search-text";
import type { FilterOption } from "../kit/controls";
import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { EmptyState, Panel } from "../kit/surface";
import { pageOf, useUrlFilters } from "../kit/use-url-filters";
import { SimpleSelect } from "../simple-select";
import {
	FORUM_FILTERS,
	FORUM_KEY,
	FORUM_STAFF_API,
	PAGE_SIZE,
	reasonWords,
} from "./forum-shared";
import type { ThreadAction } from "./thread-action";
import {
	CATEGORIES_KEY,
	fetchStaffCategories,
	ThreadCategoriesDialog,
} from "./thread-categories-dialog";
import { ThreadRow } from "./thread-row";
import { ThreadSheet } from "./thread-sheet";
import { useForumActions } from "./use-thread-actions";

const ALL_CATEGORIES = "all";

const EMPTY: Record<StaffThreadStateFilter, { hint: string; title: string }> = {
	all: { hint: "Nobody has started a thread yet.", title: "No threads" },
	locked: {
		hint: "Lock a thread from its menu to stop new replies.",
		title: "No locked threads",
	},
	pinned: {
		hint: "Pin a thread from its menu to keep it at the top of the forum.",
		title: "No pinned threads",
	},
	removed: {
		hint: "Threads staff removed or authors deleted show up here.",
		title: "No removed threads",
	},
};

const stateOf = (value: string): StaffThreadStateFilter =>
	STAFF_THREAD_STATES.find((s) => s === value) ?? "all";
const sortOf = (value: string): StaffThreadSort =>
	STAFF_THREAD_SORTS.find((s) => s === value) ?? "activity";

const SORT_OPTIONS: { label: string; value: StaffThreadSort }[] = [
	{ label: "Last activity", value: "activity" },
	{ label: "Newest first", value: "newest" },
	{ label: "Most replies", value: "replies" },
	{ label: "Most views", value: "views" },
];

function emptyWords(input: {
	narrowed: boolean;
	state: StaffThreadStateFilter;
	unknownAuthor: boolean;
}) {
	if (input.unknownAuthor) {
		return {
			hint: "The author in this link matches no player. Clear the author filter to see everyone.",
			title: "No player found for this author",
		};
	}
	if (input.narrowed) {
		return {
			hint: "Try another title, category or state.",
			title: "No threads match these filters",
		};
	}
	return EMPTY[input.state];
}

/** Threads of all players: find, read, pin, lock, re-categorise, remove, restore. */
export function ThreadsView({ viewerId }: { viewerId: string }) {
	const [filters, setFilters] = useUrlFilters(FORUM_FILTERS);
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const state = stateOf(filters.state);
	const sort = sortOf(filters.sort);
	const page = pageOf(filters.page);

	const [detail, setDetail] = useState<StaffThreadRow | null>(null);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [pending, setPending] = useState<{
		action: "remove" | "restore";
		row: StaffThreadRow;
	} | null>(null);
	const [asking, setAsking] = useState(false);
	const [retagging, setRetagging] = useState<StaffThreadRow | null>(null);
	const [retagOpen, setRetagOpen] = useState(false);

	const actions = useForumActions((row) =>
		setDetail((d) => (d?.id === row.id ? row : d))
	);
	const categories = useQuery({
		queryFn: fetchStaffCategories,
		queryKey: CATEGORIES_KEY,
	});
	const { data, isPending, error, refetch, isFetching } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffThreadPage>(`${FORUM_STAFF_API}/threads`, {
				author: filters.author || undefined,
				category: filters.category || undefined,
				limit: PAGE_SIZE,
				page,
				q: filters.q || undefined,
				sort,
				state,
			}),
		queryKey: [
			...FORUM_KEY,
			"threads",
			{
				author: filters.author,
				category: filters.category,
				page,
				q: filters.q,
				sort,
				state,
			},
		],
	});

	const run = (row: StaffThreadRow, action: ThreadAction) => {
		if (action === "pin" || action === "unpin") {
			actions.setFlag(row.id, "pinned", action === "pin");
		} else if (action === "lock" || action === "unlock") {
			actions.setFlag(row.id, "locked", action === "lock");
		} else if (action === "categories") {
			// One dialog at a time: the detail panel closes first.
			setSheetOpen(false);
			setRetagging(row);
			setRetagOpen(true);
		} else {
			setSheetOpen(false);
			setPending({ action, row });
			setAsking(true);
		}
	};

	const counts = data?.counts;
	const stateOptions: FilterOption<StaffThreadStateFilter>[] = [
		{ count: counts?.all, label: "All", value: "all" },
		{ count: counts?.pinned, label: "Pinned", value: "pinned" },
		{ count: counts?.locked, label: "Locked", value: "locked" },
		{ count: counts?.removed, label: "Removed", value: "removed" },
	];
	const categoryOptions = [
		{ label: "All categories", value: ALL_CATEGORIES },
		...(categories.data?.items ?? []).map((c) => ({
			label: c.name,
			value: c.id,
		})),
	];
	const items = data?.items ?? [];
	const words = reasonWords("thread", pending?.action ?? "remove");
	const empty = emptyWords({
		narrowed: Boolean(filters.q || filters.category),
		state,
		unknownAuthor: Boolean(filters.author && data && !data.filterAuthor),
	});

	return (
		<>
			<FilterBar>
				<SearchField
					label="Search threads by title"
					onChange={setText}
					placeholder="Part of a title"
					value={text}
				/>
				<FilterChips
					label="State"
					onChange={(next) => setFilters({ state: next === "all" ? "" : next })}
					options={stateOptions}
					value={state}
				/>
				<SimpleSelect
					aria-label="Category"
					className="h-9"
					onChange={(next) =>
						setFilters({ category: next === ALL_CATEGORIES ? "" : next })
					}
					options={categoryOptions}
					value={filters.category || ALL_CATEGORIES}
				/>
				{filters.author ? (
					<AuthorFilterChip
						loading={isPending}
						onClear={() => setFilters({ author: "" })}
						person={data?.filterAuthor ?? null}
					/>
				) : null}
				<SortSelect
					onChange={(next) =>
						setFilters({ sort: next === "activity" ? "" : next })
					}
					options={SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{isPending ? <ListSkeleton /> : null}
			{error && !data ? (
				<ListError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the threads"
				/>
			) : null}
			{data && items.length === 0 ? (
				<EmptyState
					hint={empty.hint}
					icon={MessagesSquareIcon}
					title={empty.title}
				/>
			) : null}
			{data && items.length > 0 ? (
				<Panel
					className="transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<Table aria-label="Threads">
						<TableHeader>
							<TableRow>
								<TableHead className="pl-3">Thread</TableHead>
								<TableHead className="hidden md:table-cell">Author</TableHead>
								<TableHead className="hidden text-right lg:table-cell">
									Replies and views
								</TableHead>
								<TableHead className="hidden md:table-cell">
									Last activity
								</TableHead>
								<TableHead>
									<span className="sr-only md:not-sr-only">State</span>
								</TableHead>
								<TableHead className="w-10 pr-3">
									<span className="sr-only">Actions</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{items.map((row) => (
								<ThreadRow
									busy={actions.busy}
									key={row.id}
									onAction={(action) => run(row, action)}
									onOpen={() => {
										setDetail(row);
										setSheetOpen(true);
									}}
									row={row}
								/>
							))}
						</TableBody>
					</Table>
				</Panel>
			) : null}
			{data ? (
				<Pager
					limit={data.limit}
					noun="thread"
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			) : null}
			<ThreadSheet
				busy={actions.busy}
				onAction={run}
				onClose={() => setSheetOpen(false)}
				open={sheetOpen}
				row={detail}
				viewerId={viewerId}
			/>
			<ThreadCategoriesDialog
				onOpenChange={setRetagOpen}
				onSave={(thread, ids) =>
					actions.setCategories(thread.id, ids, () => setRetagOpen(false))
				}
				open={retagOpen}
				saving={actions.saving}
				thread={retagging}
			/>
			<ReasonDialog
				confirmLabel={words.confirmLabel}
				description={words.description}
				destructive={words.destructive}
				onConfirm={(reason) => {
					if (pending) {
						actions.moderateThread({
							action: pending.action,
							id: pending.row.id,
							reason,
						});
					}
				}}
				onOpenChange={setAsking}
				open={asking}
				title={words.title}
			/>
		</>
	);
}
