"use client";

import { hasRole } from "@hype/auth/role-rank";
import type {
	StaffItemBulkAction,
	StaffItemPage,
	StaffItemRow,
} from "@hype/contracts/staff-items";
import { Button } from "@hype/ui/components/button";
import {
	keepPreviousData,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { LayoutGridIcon, PackageIcon, PlusIcon, TableIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";

import {
	FilterBar,
	FilterChips,
	Pager,
	SearchField,
	SortSelect,
} from "@/components/admin/kit/controls";
import {
	EmptyState,
	Panel,
	StaffPage,
	StatTile,
} from "@/components/admin/kit/surface";
import { pageOf, useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { SimpleSelect } from "@/components/admin/simple-select";
import { Num } from "@/components/core/num";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { api } from "@/lib/api-client";
import { BulkBar, BulkDialog } from "./bulk-actions";
import { NEW_ITEM_HREF } from "./item-pages";
import { fetchItemsMeta, ITEMS_API, ITEMS_KEY, META_KEY } from "./items-api";
import {
	ANY,
	ITEM_FILTER_DEFAULTS,
	isNarrowed,
	KIND_OPTIONS,
	kindOf,
	MIN_QUERY_LENGTH,
	PAGE_SIZE,
	qualityChips,
	SORT_OPTIONS,
	STATE_OPTIONS,
	sortOf,
	stateOf,
	typeOptions,
	viewOf,
} from "./items-filters";
import { ItemsGrid } from "./items-grid";
import { ItemsTable } from "./items-table";
import { ItemRowsSkeleton, LoadError } from "./list-states";
import { SubmissionPicker } from "./submission-picker";

const VIEWS = [
	{ icon: TableIcon, label: "Table", value: "table" },
	{ icon: LayoutGridIcon, label: "Cards", value: "grid" },
] as const;

type ItemFilters = Record<keyof typeof ITEM_FILTER_DEFAULTS, string>;
type SetItemFilters = (patch: Partial<ItemFilters>) => void;

/** The rows ticked for a bulk action, kept across pages by id. */
function useItemSelection(items: StaffItemRow[]) {
	const [selected, setSelected] = useState<Map<string, StaffItemRow>>(
		() => new Map()
	);
	const toggle = (row: StaffItemRow) =>
		setSelected((current) => {
			const next = new Map(current);
			if (next.has(row.id)) {
				next.delete(row.id);
			} else {
				next.set(row.id, row);
			}
			return next;
		});
	const toggleAll = (checked: boolean) =>
		setSelected((current) => {
			const next = new Map(current);
			for (const row of items) {
				if (checked) {
					next.set(row.id, row);
				} else {
					next.delete(row.id);
				}
			}
			return next;
		});
	const byId = new Map(items.map((row) => [row.id, row]));
	const toggleId = (id: string) => {
		const row = byId.get(id) ?? selected.get(id);
		if (row) {
			toggle(row);
		}
	};
	const clear = () => setSelected(new Map());
	return { clear, selected, toggleAll, toggleId };
}

/** The owner's buttons in the page header: pick a submission, or a new item. */
function RootActions() {
	return (
		<>
			<SubmissionPicker />
			<Button nativeButton={false} render={<Link href={NEW_ITEM_HREF} />}>
				<PlusIcon />
				New item
			</Button>
		</>
	);
}

function ItemStats({ stats }: { stats: StaffItemPage["stats"] }) {
	return (
		<div className="grid grid-cols-2 gap-3 md:grid-cols-4">
			<StatTile label="Items in total" value={<Num value={stats.total} />} />
			<StatTile
				hint="Price above 0 and not retired"
				label="On sale"
				tone="good"
				value={<Num value={stats.shop} />}
			/>
			<StatTile
				hint="Out of the shop and the drops"
				label="Retired"
				value={<Num value={stats.retired} />}
			/>
			<StatTile
				hint="Named by a challenge, contract or battle pass"
				label="Used as rewards"
				value={<Num value={stats.rewards} />}
			/>
		</div>
	);
}

/** Table or cards, as two icon buttons in a radio group. */
function ViewSwitch({
	view,
	onView,
}: {
	view: string;
	onView: (view: (typeof VIEWS)[number]["value"]) => void;
}) {
	return (
		<div
			aria-label="View"
			className="flex shrink-0 gap-1 rounded-full bg-tint p-1"
			role="radiogroup"
		>
			{VIEWS.map((option) => (
				// biome-ignore lint/a11y/useSemanticElements: two icon buttons as a radio group, like the kit's filter chips
				<button
					aria-checked={view === option.value}
					aria-label={`${option.label} view`}
					className="flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-foreground aria-checked:text-background"
					key={option.value}
					onClick={() => onView(option.value)}
					role="radio"
					type="button"
				>
					<option.icon aria-hidden className="size-4" />
				</button>
			))}
		</div>
	);
}

/** No rows: either nothing matches the filters, or there are no items yet. */
function NoItems({
	narrowed,
	onClear,
}: {
	narrowed: boolean;
	onClear: () => void;
}) {
	return (
		<EmptyState
			action={
				narrowed ? (
					<Button onClick={onClear} variant="outline">
						Clear search and filters
					</Button>
				) : undefined
			}
			hint={
				narrowed
					? "No item matches the search and the filters you chose."
					: "There are no items yet. The owner can create the first one with New item."
			}
			icon={PackageIcon}
			title={narrowed ? "No matching items" : "No items"}
		/>
	);
}

/** The rows of the page in the chosen view; tick boxes only for the owner. */
function ItemRows({
	items,
	view,
	stale,
	selection,
}: {
	items: StaffItemRow[];
	view: string;
	stale: boolean;
	selection: ReturnType<typeof useItemSelection> | null;
}) {
	const selectedIds = selection
		? new Set(selection.selected.keys())
		: undefined;
	return (
		<div
			className="transition-opacity data-[stale=true]:opacity-60"
			data-stale={stale}
		>
			{view === "table" ? (
				<Panel flush>
					<ItemsTable
						items={items}
						onToggle={selection?.toggleId}
						onToggleAll={selection?.toggleAll}
						selected={selectedIds}
					/>
				</Panel>
			) : (
				<ItemsGrid
					items={items}
					onToggle={selection?.toggleId}
					selected={selectedIds}
				/>
			)}
		</div>
	);
}

/** The search box, the three selects and the sort. */
function ItemFilterBar({
	filters,
	setFilters,
	text,
	setText,
	types,
}: {
	filters: ItemFilters;
	setFilters: SetItemFilters;
	text: string;
	setText: (text: string) => void;
	types: Parameters<typeof typeOptions>[0];
}) {
	const anyToEmpty = (next: string) => (next === ANY ? "" : next);
	return (
		<FilterBar>
			<SearchField
				label="Search items"
				onChange={setText}
				placeholder="Name, or an item id"
				value={text}
			/>
			<SimpleSelect
				aria-label="Type"
				onChange={(next) => setFilters({ type: anyToEmpty(next) })}
				options={typeOptions(types)}
				value={filters.type || ANY}
			/>
			<SimpleSelect
				aria-label="Kind"
				onChange={(next) => setFilters({ kind: anyToEmpty(next) })}
				options={KIND_OPTIONS}
				value={kindOf(filters.kind)}
			/>
			<SimpleSelect
				aria-label="State"
				onChange={(next) => setFilters({ state: anyToEmpty(next) })}
				options={STATE_OPTIONS}
				value={stateOf(filters.state)}
			/>
			<SortSelect
				onChange={(next) => setFilters({ sort: next })}
				options={SORT_OPTIONS}
				value={sortOf(filters.sort)}
			/>
		</FilterBar>
	);
}

/** One page of items for the filters in the address. */
function useItemsPage(filters: ItemFilters) {
	const sort = sortOf(filters.sort);
	const state = stateOf(filters.state);
	const kind = kindOf(filters.kind);
	const page = pageOf(filters.page);
	return useQuery({
		placeholderData: keepPreviousData,
		queryFn: () =>
			api.get<StaffItemPage>(ITEMS_API, {
				kind: kind === ANY ? undefined : kind,
				limit: PAGE_SIZE,
				page,
				q: filters.q || undefined,
				quality: filters.quality || undefined,
				sort: sort === "name" ? undefined : sort,
				state: state === ANY ? undefined : state,
				type: filters.type || undefined,
			}),
		queryKey: [
			...ITEMS_KEY,
			"list",
			{ ...filters, page, q: filters.q, view: undefined },
		],
	});
}

/** Items: every store item, with search, filters, two views and bulk actions. */
export function ItemsManager({ viewerRole }: { viewerRole: string }) {
	const isRoot = hasRole(viewerRole, "root");
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(ITEM_FILTER_DEFAULTS);
	const [text, setText] = useState(filters.q);
	const [bulk, setBulk] = useState<StaffItemBulkAction | null>(null);
	const typed = useDebouncedValue(text.trim(), 300);
	const q = typed.length >= MIN_QUERY_LENGTH ? typed : "";
	// Only a settled keystroke writes the address; the filters change
	// identity on every navigation and must not re-run this.
	// biome-ignore lint/correctness/useExhaustiveDependencies: see above
	useEffect(() => {
		if (q !== filters.q) {
			setFilters({ q });
		}
	}, [q]);

	const meta = useQuery({
		queryFn: fetchItemsMeta,
		queryKey: META_KEY,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const { data, isPending, error, refetch, isFetching } = useItemsPage(filters);
	const items = data?.items ?? [];
	const selection = useItemSelection(items);
	const { selected } = selection;
	const clearFilters = () => {
		setText("");
		setFilters({ kind: "", q: "", quality: "", state: "", type: "" });
	};

	return (
		<StaffPage
			actions={isRoot ? <RootActions /> : null}
			description="Every item of Titan: what it is, what it costs and who holds it. Open one to edit it."
			title="Items"
		>
			{data ? <ItemStats stats={data.stats} /> : null}
			<ItemFilterBar
				filters={filters}
				setFilters={setFilters}
				setText={setText}
				text={text}
				types={meta.data?.types ?? []}
			/>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<FilterChips
					label="Quality"
					onChange={(next) => setFilters({ quality: next })}
					options={qualityChips(data?.counts.quality, filters.quality)}
					value={filters.quality}
				/>
				<ViewSwitch
					onView={(next) => setFilters({ page: filters.page, view: next })}
					view={viewOf(filters.view)}
				/>
			</div>
			{isPending ? <ItemRowsSkeleton /> : null}
			{error && !data ? (
				<LoadError
					error={error}
					onRetry={() => refetch()}
					title="Could not load the items"
				/>
			) : null}
			{data && items.length === 0 ? (
				<NoItems narrowed={isNarrowed(filters)} onClear={clearFilters} />
			) : null}
			{items.length > 0 ? (
				<ItemRows
					items={items}
					selection={isRoot ? selection : null}
					stale={isFetching}
					view={viewOf(filters.view)}
				/>
			) : null}
			{data ? (
				<Pager
					limit={data.limit}
					noun="item"
					onPage={(next) => setFilters({ page: String(next) })}
					page={data.page}
					pages={data.pages}
					total={data.total}
				/>
			) : null}
			{isRoot && selected.size > 0 ? (
				<BulkBar
					count={selected.size}
					onAction={setBulk}
					onClear={selection.clear}
				/>
			) : null}
			{isRoot && bulk ? (
				<BulkDialog
					action={bulk}
					onClose={() => setBulk(null)}
					onDone={() => {
						selection.clear();
						queryClient.invalidateQueries({ queryKey: ITEMS_KEY });
					}}
					rows={[...selected.values()]}
				/>
			) : null}
		</StaffPage>
	);
}
