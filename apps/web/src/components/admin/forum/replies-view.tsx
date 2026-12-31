"use client";

import { FORUM_BULK_MAX } from "@hype/contracts/forum-bulk";
import {
	STAFF_CONTENT_STATES,
	STAFF_REPLY_SORTS,
	type StaffContentStateFilter,
	type StaffReplyPage,
	type StaffReplyRow,
	type StaffReplySort,
	type StaffThreadDetail,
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
import { MessageSquareIcon, XIcon } from "lucide-react";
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
import {
	ForumBulkDialog,
	type ForumBulkRequest,
	replyBulkActions,
} from "./forum-bulk";
import {
	FORUM_FILTERS,
	FORUM_KEY,
	FORUM_STAFF_API,
	PAGE_SIZE,
	reasonWords,
} from "./forum-shared";
import { type ReplyAction, ReplyRow, ReplySheet } from "./reply-parts";
import { useForumActions } from "./use-thread-actions";

const stateOf = (value: string): StaffContentStateFilter =>
	STAFF_CONTENT_STATES.find((s) => s === value) ?? "visible";
const sortOf = (value: string): StaffReplySort =>
	STAFF_REPLY_SORTS.find((s) => s === value) ?? "newest";

const SORT_OPTIONS: { label: string; value: StaffReplySort }[] = [
	{ label: "Newest first", value: "newest" },
	{ label: "Oldest first", value: "oldest" },
];

function emptyWords(input: {
	author: string;
	data: StaffReplyPage | undefined;
	searching: boolean;
	state: StaffContentStateFilter;
}) {
	const windowDays = input.data?.searchWindowDays;
	if (input.author && input.data && !input.data.filterAuthor) {
		return {
			hint: "The author in this link matches no player. Clear the author filter to see everyone.",
			title: "No player found for this author",
		};
	}
	if (input.searching) {
		return {
			hint: windowDays
				? `Search reads the last ${windowDays} days. Choose a thread or a player to search all of their replies.`
				: "Try other words, or look under another state.",
			title: "No replies match this search",
		};
	}
	if (input.state === "removed") {
		return {
			hint: "Replies staff removed or authors deleted show up here.",
			title: "No removed replies",
		};
	}
	return { hint: "Nobody has replied here yet.", title: "No replies" };
}

/** The State chips, each with its count once the first page is in. */
function stateOptionsOf(
	counts: StaffReplyPage["counts"] | undefined
): FilterOption<StaffContentStateFilter>[] {
	return [
		{ count: counts?.visible, label: "Visible", value: "visible" },
		{ count: counts?.removed, label: "Removed", value: "removed" },
		{
			count: counts ? counts.visible + counts.removed : undefined,
			label: "All",
			value: "all",
		},
	];
}

/** Removable "Thread: title" chip for replies narrowed to one thread. */
function ThreadFilterChip({
	threadId,
	onClear,
}: {
	threadId: string;
	onClear: () => void;
}) {
	const { data, isPending } = useQuery({
		queryFn: () =>
			api.get<StaffThreadDetail>(`${FORUM_STAFF_API}/threads/${threadId}`),
		queryKey: [...FORUM_KEY, "thread", threadId],
	});
	let title = "Unknown thread";
	if (data) {
		({ title } = data);
	} else if (isPending) {
		title = "Loading";
	}
	return (
		<span className="inline-flex h-9 max-w-full items-center gap-1 rounded-full bg-brand/15 pr-1 pl-3.5 font-medium text-brand-text text-sm">
			<span className="max-w-64 truncate">Thread: {title}</span>
			<button
				aria-label="Show replies of all threads"
				className="flex size-7 shrink-0 items-center justify-center rounded-full outline-none hover:bg-brand/20 focus-visible:ring-2 focus-visible:ring-ring"
				onClick={onClear}
				type="button"
			>
				<XIcon aria-hidden className="size-3.5" />
			</button>
		</span>
	);
}

// The bulk bar makes the plural by adding "s":
// "replie" + "s" reads right until they take a plural of their own.
function replyNoun(count: number | undefined): string {
	return count === 1 ? "reply" : "replie";
}

/** Replies of all players: find, read, remove with a reason, restore. */
export function RepliesView({ viewerId }: { viewerId: string }) {
	const [filters, setFilters] = useUrlFilters(FORUM_FILTERS, IN_PLACE);
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const state = stateOf(filters.state);
	const sort = sortOf(filters.sort);

	const [detail, setDetail] = useState<StaffReplyRow | null>(null);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [pending, setPending] = useState<{
		action: ReplyAction;
		row: StaffReplyRow;
	} | null>(null);
	const [asking, setAsking] = useState(false);
	const actions = useForumActions();

	const query = useInfiniteQuery({
		getNextPageParam: (last: StaffReplyPage) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffReplyPage>(`${FORUM_STAFF_API}/replies`, {
				author: filters.author || undefined,
				limit: PAGE_SIZE,
				page: pageParam,
				q: filters.q || undefined,
				sort,
				state,
				thread: filters.thread || undefined,
			}),
		queryKey: [
			...FORUM_KEY,
			"replies",
			{
				author: filters.author,
				q: filters.q,
				sort,
				state,
				thread: filters.thread,
			},
		],
	});
	const { error, isFetching, isPending, refetch } = query;
	const data = query.data?.pages[0];
	const items = useMemo(
		() => uniqueItems(query.data?.pages, (r) => r.id),
		[query.data]
	);

	// Bulk (#1214): the selection starts over on another filter.
	const pageIds = useMemo(() => items.map((r) => r.id), [items]);
	const selection = useBulkSelection(
		pageIds,
		data?.total ?? 0,
		`${state}|${filters.thread}|${filters.author}|${filters.q}|${sort}`
	);
	const [bulk, setBulk] = useState<ForumBulkRequest | null>(null);

	const ask = (row: StaffReplyRow, action: ReplyAction) => {
		// One dialog at a time: the detail panel closes first.
		setSheetOpen(false);
		setPending({ action, row });
		setAsking(true);
	};

	const stateOptions = stateOptionsOf(data?.counts);
	const hasRows = Boolean(data) && items.length > 0;
	const bulkNoun = replyNoun(selection.count);
	const words = reasonWords("reply", pending?.action ?? "remove");
	const empty = emptyWords({
		author: filters.author,
		data,
		searching: Boolean(filters.q),
		state,
	});

	return (
		<>
			<FilterBar>
				<SearchField
					label="Search replies"
					onChange={setText}
					placeholder="Words in a reply"
					value={text}
				/>
				<FilterChips
					label="State"
					onChange={(next) =>
						setFilters({ state: next === "visible" ? "" : next })
					}
					options={stateOptions}
					value={state}
				/>
				{filters.thread ? (
					<ThreadFilterChip
						onClear={() => setFilters({ thread: "" })}
						threadId={filters.thread}
					/>
				) : null}
				{filters.author ? (
					<AuthorFilterChip
						loading={isPending}
						onClear={() => setFilters({ author: "" })}
						person={data?.filterAuthor ?? null}
					/>
				) : null}
				<SortSelect
					onChange={(next) =>
						setFilters({ sort: next === "newest" ? "" : next })
					}
					options={SORT_OPTIONS}
					value={sort}
				/>
			</FilterBar>
			{filters.q && data?.searchWindowDays ? (
				<p className="text-muted-foreground text-sm">
					Search reads the replies of the last {data.searchWindowDays} days.
					Choose a thread or a player to search all of their replies.
				</p>
			) : null}
			{isPending ? <ListSkeleton /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the replies"
				/>
			) : null}
			{data && items.length === 0 ? (
				<EmptyState
					hint={empty.hint}
					icon={MessageSquareIcon}
					title={empty.title}
				/>
			) : null}
			{hasRows ? (
				<>
					<SelectAllMatching
						max={FORUM_BULK_MAX}
						noun="replie"
						pageSize={PAGE_SIZE}
						selection={selection}
					/>
					<Panel
						className="@container transition-opacity data-[stale=true]:opacity-60"
						data-stale={isFetching}
						flush
					>
						<Table aria-label="Replies">
							<TableHeader>
								<TableRow>
									<TableHead className="w-10 pl-3">
										<SelectPageCheckbox selection={selection} />
									</TableHead>
									<TableHead className="hidden pl-3 @4xl:table-cell">
										Author
									</TableHead>
									<TableHead className="pl-3 @4xl:pl-2">Reply</TableHead>
									<TableHead className="hidden @4xl:table-cell">
										Written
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
									<ReplyRow
										busy={actions.busy}
										key={row.id}
										onAction={(action) => ask(row, action)}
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
				</>
			) : null}
			<BulkActionBar
				actions={replyBulkActions(state)}
				busy={actions.busy}
				noun={bulkNoun}
				onAction={(action) =>
					setBulk({
						action,
						kind: "replies",
						target: selection.allMatching
							? {
									filter: {
										author: filters.author || undefined,
										q: filters.q || undefined,
										state,
										thread: filters.thread || undefined,
									},
								}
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
			{hasRows ? (
				<InfiniteEnd
					count={items.length}
					noun={items.length === 1 ? "reply" : "replies"}
					query={query}
				/>
			) : null}
			<ReplySheet
				busy={actions.busy}
				onAction={ask}
				onClose={() => setSheetOpen(false)}
				open={sheetOpen}
				row={detail}
				viewerId={viewerId}
			/>
			<ReasonDialog
				confirmLabel={words.confirmLabel}
				description={words.description}
				destructive={words.destructive}
				onConfirm={(reason) =>
					pending
						? actions.moderateReply({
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
