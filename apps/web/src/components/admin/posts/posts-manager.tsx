"use client";

import type {
	StaffContentKind,
	StaffContentPage,
	StaffContentRow,
} from "@hype/contracts/staff-content";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useMutation,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { SquarePenIcon, Trash2Icon } from "lucide-react";
import { useState } from "react";
import { ReasonDialog } from "@/components/core/reason-dialog";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";
import { toast } from "@/lib/toast";

import { fail, ListError, ListSkeleton } from "../content/parts";
import { useSearchText } from "../content/use-search-text";
import { Pager } from "../kit/controls";
import { EmptyState, Panel } from "../kit/surface";
import { useUrlFilters } from "../kit/use-url-filters";
import type { BulkResult } from "./bulk-remove";
import { bulkSummary, removeInTurn } from "./bulk-remove";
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

type Pending =
	| { action: RowAction; row: StaffContentRow; type: "one" }
	| { ids: string[]; type: "bulk" };

const NOTHING: ReadonlySet<string> = new Set();

function bulkToast(result: BulkResult) {
	const text = bulkSummary(result);
	if (result.failures.length === 0) {
		toast.success(text);
	} else if (result.removed === 0) {
		toast.error(text);
	} else {
		toast.warning(text);
	}
}

/** The reason dialog's words for what is about to happen. */
function pendingWords(kind: StaffContentKind, pending: Pending | null) {
	if (!pending) {
		return reasonWords(kind, "remove");
	}
	return pending.type === "bulk"
		? reasonWords(kind, "bulk", pending.ids.length)
		: reasonWords(kind, pending.action, 1);
}

/** `ids` with `id` added (checked) or taken out. */
function toggled(
	ids: ReadonlySet<string>,
	id: string,
	checked: boolean
): ReadonlySet<string> {
	const next = new Set(ids);
	if (checked) {
		next.add(id);
	} else {
		next.delete(id);
	}
	return next;
}

/** The bar over the list while rows are selected or a bulk removal runs. */
function SelectionBar({
	busy,
	count,
	noun,
	onClear,
	onRemove,
	progress,
}: {
	busy: boolean;
	count: number;
	noun: string;
	onClear: () => void;
	onRemove: () => void;
	progress: string | null;
}) {
	if (count === 0 && !progress) {
		return null;
	}
	return (
		<div
			aria-live="polite"
			className="bg-brand/12 flex flex-wrap items-center justify-between gap-2 rounded-xl px-4 py-2.5"
			role="status"
		>
			<span className="font-medium tabular-nums">
				{progress ?? `${countLabel(count, noun)} selected`}
			</span>
			<span className="flex flex-wrap items-center gap-2">
				<Button disabled={busy} onClick={onClear} size="sm" variant="ghost">
					Clear selection
				</Button>
				<Button
					disabled={busy || count === 0}
					onClick={onRemove}
					size="sm"
					variant="destructive"
				>
					<Trash2Icon data-icon="inline-start" />
					Remove selected
				</Button>
			</span>
		</div>
	);
}

/**
 * Posts manager: activity posts, their comments and profile comments of all
 * players. Find, read, remove with a reason, restore what staff removed.
 */
export function PostsManager({ viewerId }: { viewerId: string }) {
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(POSTS_FILTERS);
	const [text, setText] = useSearchText(filters.q, (q) => setFilters({ q }));
	const { from, kind, page, sort, state, to } = readPostsFilters(filters);
	const noun = KIND_NOUN[kind];

	const [detail, setDetail] = useState<StaffContentRow | null>(null);
	const [sheetOpen, setSheetOpen] = useState(false);
	const [pending, setPending] = useState<Pending | null>(null);
	const [asking, setAsking] = useState(false);
	const [progress, setProgress] = useState<string | null>(null);

	// A selection belongs to the list it was made on: another kind, state,
	// page, search, author, order or date range starts with nothing selected.
	const query = {
		author: filters.author || undefined,
		from: from || undefined,
		kind,
		page,
		q: filters.q || undefined,
		sort,
		state,
		to: to || undefined,
	};
	const scope = JSON.stringify(query);
	const [selection, setSelection] = useState({ ids: NOTHING, scope });
	const selected = selection.scope === scope ? selection.ids : NOTHING;
	const setSelected = (ids: ReadonlySet<string>) =>
		setSelection({ ids, scope });

	const { data, isPending, error, refetch, isFetching } = useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffContentPage>(BASE, { ...query, limit: PAGE_SIZE }),
		queryKey: [...POSTS_KEY, query],
	});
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
	const actMany = useMutation({
		mutationFn: (input: { ids: string[]; reason: string }) =>
			removeInTurn(
				input.ids,
				(id) =>
					api.post(`${BASE}/${kind}/${id}/remove`, { reason: input.reason }),
				(done, total) => setProgress(`Removing ${done} of ${total}`)
			),
		onError: fail("Could not remove the selection"),
		onSettled: () => {
			setProgress(null);
			setSelected(new Set());
			refresh();
		},
		onSuccess: bulkToast,
	});
	const busy = actOne.isPending || actMany.isPending;

	const ask = (next: Pending) => {
		// One dialog at a time: the detail panel closes before the reason is asked.
		setSheetOpen(false);
		setPending(next);
		setAsking(true);
	};
	const confirm = (reason: string) => {
		if (pending?.type === "one") {
			actOne.mutate({ action: pending.action, reason, row: pending.row });
		} else if (pending?.type === "bulk") {
			actMany.mutate({ ids: pending.ids, reason });
		}
	};

	const items = data?.items ?? [];
	const selectedIds = items
		.filter((r) => r.can.remove && selected.has(r.id))
		.map((r) => r.id);
	const words = pendingWords(kind, pending);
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
			{filters.q && data?.searchWindowDays ? (
				<p className="text-muted-foreground text-sm">
					Search reads the {KIND_PLURAL[kind]} of the last{" "}
					{data.searchWindowDays} days. Open a player and choose their{" "}
					{KIND_PLURAL[kind]} to search all of them.
				</p>
			) : null}
			<SelectionBar
				busy={busy}
				count={selectedIds.length}
				noun={noun}
				onClear={() => setSelected(new Set())}
				onRemove={() => ask({ ids: selectedIds, type: "bulk" })}
				progress={progress}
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
				<Panel
					className="transition-opacity data-[stale=true]:opacity-60"
					data-stale={isFetching}
					flush
				>
					<PostsTable
						busy={busy}
						items={items}
						kind={kind}
						onAction={(row, action) => ask({ action, row, type: "one" })}
						onOpen={(row) => {
							setDetail(row);
							setSheetOpen(true);
						}}
						onSelect={(id, checked) =>
							setSelected(toggled(selected, id, checked))
						}
						onSelectAll={(checked) =>
							setSelected(
								new Set(
									checked
										? items.filter((r) => r.can.remove).map((r) => r.id)
										: []
								)
							)
						}
						selected={selected}
					/>
				</Panel>
			) : null}
			{data ? (
				<Pager
					limit={data.limit}
					noun={noun}
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			) : null}
			<PostSheet
				busy={busy}
				onAction={(row, action) => ask({ action, row, type: "one" })}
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
