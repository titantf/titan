"use client";

import type {
	StaffContentStateFilter,
	StaffReplyPage,
	StaffReplyRow,
	StaffReplySort,
	StaffThreadDetail,
} from "@hype/contracts/staff-content";
import {
	STAFF_CONTENT_STATES,
	STAFF_REPLY_SORTS,
} from "@hype/contracts/staff-content";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@hype/ui/components/table";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { MessageSquareIcon, XIcon } from "lucide-react";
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
import {
	FORUM_FILTERS,
	FORUM_KEY,
	FORUM_STAFF_API,
	PAGE_SIZE,
	reasonWords,
} from "./forum-shared";
import type { ReplyAction } from "./reply-parts";
import { ReplyRow, ReplySheet } from "./reply-parts";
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
	searching: boolean;
	state: StaffContentStateFilter;
	unknownAuthor: boolean;
	windowDays: number | null;
}) {
	if (input.unknownAuthor) {
		return {
			hint: "The author in this link matches no player. Clear the author filter to see everyone.",
			title: "No player found for this author",
		};
	}
	if (input.searching) {
		return {
			hint: input.windowDays
				? `Search reads the last ${input.windowDays} days. Choose a thread or a player to search all of their replies.`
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

/** Replies of all players: find, read, remove with a reason, restore. */
export function RepliesView({ viewerId }: { viewerId: string }) {
	const [filters, setFilters] = useUrlFilters(FORUM_FILTERS);
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const state = stateOf(filters.state);
	const sort = sortOf(filters.sort);
	const page = pageOf(filters.page);

	const [detail, setDetail] = useState<StaffReplyRow | null>(null);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [pending, setPending] = useState<{
		action: ReplyAction;
		row: StaffReplyRow;
	} | null>(null);
	const [asking, setAsking] = useState(false);
	const actions = useForumActions();

	const { data, isPending, error, refetch, isFetching } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffReplyPage>(`${FORUM_STAFF_API}/replies`, {
				author: filters.author || undefined,
				limit: PAGE_SIZE,
				page,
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
				page,
				q: filters.q,
				sort,
				state,
				thread: filters.thread,
			},
		],
	});

	const ask = (row: StaffReplyRow, action: ReplyAction) => {
		// One dialog at a time: the detail panel closes first.
		setSheetOpen(false);
		setPending({ action, row });
		setAsking(true);
	};

	const counts = data?.counts;
	const stateOptions: FilterOption<StaffContentStateFilter>[] = [
		{ count: counts?.visible, label: "Visible", value: "visible" },
		{ count: counts?.removed, label: "Removed", value: "removed" },
		{
			count: counts ? counts.visible + counts.removed : undefined,
			label: "All",
			value: "all",
		},
	];
	const items = data?.items ?? [];
	// The kit's Pager makes the plural by adding "s": "replie" + "s" reads
	// right until the Pager takes a plural of its own.
	const pagerNoun = data?.total === 1 ? "reply" : "replie";
	const words = reasonWords("reply", pending?.action ?? "remove");
	const empty = emptyWords({
		searching: Boolean(filters.q),
		state,
		unknownAuthor: Boolean(filters.author && data && !data.filterAuthor),
		windowDays: data?.searchWindowDays ?? null,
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
				<ListError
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
			{data && items.length > 0 ? (
				<Panel
					className="transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<Table aria-label="Replies">
						<TableHeader>
							<TableRow>
								<TableHead className="hidden pl-3 md:table-cell">
									Author
								</TableHead>
								<TableHead className="pl-3 md:pl-2">Reply</TableHead>
								<TableHead className="hidden md:table-cell">Written</TableHead>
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
								/>
							))}
						</TableBody>
					</Table>
				</Panel>
			) : null}
			{data ? (
				<Pager
					limit={data.limit}
					noun={pagerNoun}
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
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
				onConfirm={(reason) => {
					if (pending) {
						actions.moderateReply({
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
