"use client";

import { FORUM_BULK_MAX } from "@hype/contracts/forum-bulk";
import {
	STAFF_THREAD_SORTS,
	STAFF_THREAD_STATES,
	type StaffThreadPage,
	type StaffThreadRow,
	type StaffThreadSort,
	type StaffThreadStateFilter,
} from "@hype/contracts/staff-content";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import {
	keepPreviousData,
	useInfiniteQuery,
	useQuery,
} from "@tanstack/react-query";
import { MessagesSquareIcon } from "lucide-react";
import { useMemo, useState } from "react";

import {
	BulkActionBar,
	SelectAllMatching,
	SelectPageCheckbox,
} from "@/components/admin/bulk/bulk-bar";
import { useBulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";

import { AuthorFilterChip, ListSkeleton } from "../content/parts";
import { useSearchText } from "../content/use-search-text";
import {
	FilterBar,
	FilterChips,
	type FilterOption,
	SearchField,
	SortSelect,
} from "../kit/controls";
import { LoadError } from "../kit/load-error";
import { EmptyState, Panel } from "../kit/surface";
import { IN_PLACE, useUrlFilters } from "../kit/use-url-filters";
import { SimpleSelect } from "../simple-select";
import { ArchiveAge } from "./archive-age";
import {
	ForumBulkDialog,
	type ForumBulkRequest,
	threadBulkActions,
} from "./forum-bulk";
import {
	FORUM_FILTERS,
	FORUM_KEY,
	FORUM_STAFF_API,
	PAGE_SIZE,
	reasonWords,
} from "./forum-shared";
import {
	CATEGORIES_KEY,
	fetchStaffCategories,
	ThreadCategoriesDialog,
} from "./thread-categories-dialog";
import { type ThreadAction, ThreadRow } from "./thread-row";
import { ThreadSheet } from "./thread-sheet";
import { useForumActions } from "./use-thread-actions";

const ALL_CATEGORIES = "all";

const EMPTY: Record<StaffThreadStateFilter, { hint: string; title: string }> = {
	all: { hint: "Nobody has started a thread yet.", title: "No threads" },
	archived: {
		hint: "Quiet threads, and those archived from their menu, show up here.",
		title: "No archived threads",
	},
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
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one view holding its filters, paging and row actions; splitting it is follow-up work
export function ThreadsView({
	canEditArchive,
	viewerId,
}: {
	/** Admin and up: change when quiet threads are archived (#451). */
	canEditArchive: boolean;
	viewerId: string;
}) {
	const [filters, setFilters] = useUrlFilters(FORUM_FILTERS, IN_PLACE);
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const state = stateOf(filters.state);
	const sort = sortOf(filters.sort);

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
	const query = useInfiniteQuery({
		getNextPageParam: (last: StaffThreadPage) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffThreadPage>(`${FORUM_STAFF_API}/threads`, {
				author: filters.author || undefined,
				category: filters.category || undefined,
				limit: PAGE_SIZE,
				page: pageParam,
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
				q: filters.q,
				sort,
				state,
			},
		],
	});
	const { error, isFetching, isPending, refetch } = query;
	const data = query.data?.pages[0];
	const items = useMemo(
		() => uniqueItems(query.data?.pages, (t) => t.id),
		[query.data]
	);

	// Bulk (#1214): the selection starts over on another filter.
	const pageIds = useMemo(() => items.map((t) => t.id), [items]);
	const selection = useBulkSelection(
		pageIds,
		data?.total ?? 0,
		`${state}|${filters.category}|${filters.author}|${filters.q}|${sort}`
	);
	const [bulk, setBulk] = useState<ForumBulkRequest | null>(null);

	const run = (row: StaffThreadRow, action: ThreadAction) => {
		if (action === "pin" || action === "unpin") {
			actions.setFlag(row.id, "pinned", action === "pin");
		} else if (action === "lock" || action === "unlock") {
			actions.setFlag(row.id, "locked", action === "lock");
		} else if (action === "archive" || action === "unarchive") {
			actions.setFlag(row.id, "archived", action === "archive");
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
		{ count: counts?.archived, label: "Archived", value: "archived" },
		{ count: counts?.removed, label: "Removed", value: "removed" },
	];
	const categoryOptions = [
		{ label: "All categories", value: ALL_CATEGORIES },
		...(categories.data?.items ?? []).map((c) => ({
			label: c.name,
			value: c.id,
		})),
	];
	const words = reasonWords("thread", pending?.action ?? "remove");
	const bulkFilter = {
		author: filters.author || undefined,
		category: filters.category || undefined,
		q: filters.q || undefined,
		state,
	};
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
			{state === "archived" ? <ArchiveAge canEdit={canEditArchive} /> : null}
			{isPending ? <ListSkeleton /> : null}
			{error && !data ? (
				<LoadError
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
				<SelectAllMatching
					max={FORUM_BULK_MAX}
					noun="thread"
					pageSize={PAGE_SIZE}
					selection={selection}
				/>
			) : null}
			{data && items.length > 0 ? (
				<Panel
					className="@container transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<Table aria-label="Threads">
						<TableHeader>
							<TableRow>
								<TableHead className="w-10 pl-3">
									<SelectPageCheckbox selection={selection} />
								</TableHead>
								<TableHead className="pl-3">Thread</TableHead>
								<TableHead className="hidden @4xl:table-cell">Author</TableHead>
								<TableHead className="hidden text-right @5xl:table-cell">
									Replies and views
								</TableHead>
								<TableHead className="hidden @4xl:table-cell">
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
									selection={selection}
								/>
							))}
						</TableBody>
					</Table>
				</Panel>
			) : null}
			<BulkActionBar
				actions={threadBulkActions(state)}
				busy={actions.busy}
				noun="thread"
				onAction={(action) =>
					setBulk({
						action,
						kind: "threads",
						target: selection.allMatching
							? { filter: bulkFilter }
							: { ids: selection.ids },
					})
				}
				selection={selection}
			/>
			{bulk ? (
				<ForumBulkDialog
					count={selection.count}
					onClose={() => setBulk(null)}
					onDone={selection.clear}
					request={bulk}
				/>
			) : null}
			{data && items.length > 0 ? (
				<InfiniteEnd count={items.length} noun="threads" query={query} />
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
				onConfirm={(reason) =>
					pending
						? actions.moderateThread({
								action: pending.action,
								id: pending.row.id,
								reason,
							})
						: undefined
				}
				onOpenChange={setAsking}
				open={asking}
				title={words.title}
			/>
		</>
	);
}
