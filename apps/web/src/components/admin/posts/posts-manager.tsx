"use client";

import { CONTENT_BULK_MAX } from "@hype/contracts/content-bulk";
import type {
	StaffContentPage,
	StaffContentRow,
} from "@hype/contracts/staff-content";
import {
	keepPreviousData,
	useInfiniteQuery,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { SquarePenIcon } from "lucide-react";
import { useMemo, useState } from "react";

import {
	BulkActionBar,
	SelectAllMatching,
} from "@/components/admin/bulk/bulk-bar";
import { useBulkSelection } from "@/components/admin/bulk/use-bulk-selection";
import { ReasonDialog } from "@/components/core/reason-dialog";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { useViewerZone } from "@/hooks/use-viewer-zone";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { fail, ListError, ListSkeleton } from "../content/parts";
import { useSearchText } from "../content/use-search-text";
import { EmptyState, Panel } from "../kit/surface";
import { useUrlFilters } from "../kit/use-url-filters";
import {
	ContentBulkDialog,
	type ContentBulkRequest,
	contentBulkActions,
} from "./content-bulk";
import type { RowAction } from "./post-row";
import { PostSheet } from "./post-sheet";
import {
	POSTS_FILTERS,
	PostsFilterBar,
	readPostsFilters,
} from "./posts-filters";
import { PostsTable } from "./posts-table";
import { emptyWords, KIND_NOUN, KIND_PLURAL, reasonWords } from "./words";

export const POSTS_KEY = ["admin", "posts"] as const;

const BASE = "/api/social/staff/content";
const PAGE_SIZE = 25;

/** A search without a player reads the last days only: says how many. */
function SearchWindowNote({
	days,
	noun,
	searching,
}: {
	days: number | null | undefined;
	noun: string;
	searching: boolean;
}) {
	if (!(searching && days)) {
		return null;
	}
	return (
		<p className="text-muted-foreground text-sm">
			Search reads the {noun} of the last {days} days. Open a player and choose
			their {noun} to search all of them.
		</p>
	);
}

/**
 * Posts manager: activity posts, their comments and profile comments of all
 * players. Find, read, remove with a reason, restore what staff removed.
 */
export function PostsManager({ viewerId }: { viewerId: string }) {
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(POSTS_FILTERS);
	const timezone = useViewerZone();
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const { from, kind, sort, state, to } = readPostsFilters(filters);

	const [detail, setDetail] = useState<StaffContentRow | null>(null);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [pending, setPending] = useState<{
		action: RowAction;
		row: StaffContentRow;
	} | null>(null);
	const [asking, setAsking] = useState(false);
	const [bulk, setBulk] = useState<ContentBulkRequest | null>(null);

	const bulkFilter = {
		author: filters.author || undefined,
		from: from || undefined,
		q: filters.q || undefined,
		state,
		timezone,
		to: to || undefined,
	};
	const query = { ...bulkFilter, kind, sort };
	const list = useInfiniteQuery({
		getNextPageParam: (last: StaffContentPage) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffContentPage>(BASE, {
				...query,
				limit: PAGE_SIZE,
				page: pageParam,
			}),
		queryKey: [...POSTS_KEY, query],
	});
	const { error, isFetching, isPending, refetch } = list;
	const data = list.data?.pages[0];
	const refresh = () => queryClient.invalidateQueries({ queryKey: POSTS_KEY });

	const actOne = useMutation({
		mutationFn: (input: {
			action: RowAction;
			reason: string;
			row: StaffContentRow;
		}) =>
			api.post<StaffContentRow>(
				`${BASE}/${input.row.kind}/${input.row.id}/${input.action}`,
				{ reason: input.reason }
			),
		onError: (e, input) =>
			fail(`Could not ${input.action} the ${KIND_NOUN[input.row.kind]}`)(e),
		onSuccess: (updated, input) => {
			const what = KIND_NOUN[updated.kind];
			toast.success(
				input.action === "remove"
					? `Removed the ${what}. It is hidden for everyone.`
					: `Restored the ${what}. It is back on the site.`
			);
			setDetail((d) => (d?.id === updated.id ? updated : d));
			refresh();
		},
	});
	const busy = actOne.isPending;

	const ask = (row: StaffContentRow, action: RowAction) => {
		// One dialog at a time: the detail panel closes before the reason is asked.
		setSheetOpen(false);
		setPending({ action, row });
		setAsking(true);
	};
	const confirm = (reason: string) => {
		if (pending) {
			actOne.mutate({ ...pending, reason });
		}
	};

	const items = useMemo(
		() => uniqueItems(list.data?.pages, (r) => r.id),
		[list.data]
	);
	// Bulk (#1214): the selection starts over on another kind, filter or order.
	const pageIds = useMemo(() => items.map((r) => r.id), [items]);
	const selection = useBulkSelection(
		pageIds,
		data?.total ?? 0,
		JSON.stringify(query)
	);
	const words = reasonWords(kind, pending?.action ?? "remove");
	const empty = emptyWords({
		dated: Boolean(from || to),
		kind,
		searching: Boolean(filters.q),
		state,
		unknownAuthor: Boolean(filters.author && data && !data.filterAuthor),
		windowDays: data?.searchWindowDays ?? null,
	});

	return (
		<>
			<PostsFilterBar
				data={data}
				filters={filters}
				loading={isPending}
				setFilters={setFilters}
				setText={setText}
				text={text}
			/>
			<SearchWindowNote
				days={data?.searchWindowDays}
				noun={KIND_PLURAL[kind]}
				searching={Boolean(filters.q)}
			/>
			{isPending ? <ListSkeleton /> : null}
			{error && !data ? (
				<ListError
					error={error}
					onRetry={() => refetch()}
					title={`Could not load the ${KIND_PLURAL[kind]}`}
				/>
			) : null}
			{data && items.length === 0 ? (
				<EmptyState
					hint={empty.hint}
					icon={SquarePenIcon}
					title={empty.title}
				/>
			) : null}
			{data && items.length > 0 ? (
				<>
					<SelectAllMatching
						max={CONTENT_BULK_MAX}
						noun={KIND_NOUN[kind]}
						pageSize={PAGE_SIZE}
						selection={selection}
					/>
					<Panel
						className="transition-opacity data-[stale=true]:opacity-60"
						data-stale={isFetching}
						flush
					>
						<PostsTable
							busy={busy}
							items={items}
							kind={kind}
							onAction={ask}
							onOpen={(row) => {
								setDetail(row);
								setSheetOpen(true);
							}}
							selection={selection}
						/>
					</Panel>
				</>
			) : null}
			<BulkActionBar
				actions={contentBulkActions(kind, state)}
				busy={busy}
				noun={KIND_NOUN[kind]}
				onAction={(action) =>
					setBulk({
						action,
						kind,
						target: selection.allMatching
							? { filter: bulkFilter }
							: { ids: selection.ids },
					})
				}
				selection={selection}
			/>
			{bulk ? (
				<ContentBulkDialog
					count={selection.count}
					onClose={() => setBulk(null)}
					onDone={() => {
						selection.clear();
						refresh();
					}}
					request={bulk}
				/>
			) : null}
			{data && items.length > 0 ? (
				<InfiniteEnd
					count={items.length}
					noun={KIND_PLURAL[kind]}
					query={list}
				/>
			) : null}
			<PostSheet
				busy={busy}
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
				onConfirm={confirm}
				onOpenChange={setAsking}
				open={asking}
				title={words.title}
			/>
		</>
	);
}
