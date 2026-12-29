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
	useInfiniteQuery,
	useQuery,
	useQueryClient,
} from "@tanstack/react-query";
import { LayoutGridIcon, PackageIcon, PlusIcon, TableIcon } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { chipTabStop } from "@/components/admin/kit/chip-keys";
import { FilterReset, pickByKey } from "@/components/admin/kit/controls";
import { LoadError } from "@/components/admin/kit/load-error";
import {
	EmptyState,
	Panel,
	StaffPage,
	StatTile,
} from "@/components/admin/kit/surface";
import { useUrlFilters } from "@/components/admin/kit/use-url-filters";
import { Num } from "@/components/core/num";
import { ListBar } from "@/components/items/picker/list-bar";
import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";
import { BulkBar, BulkDialog } from "./bulk-actions";
import { NEW_ITEM_HREF } from "./item-pages";
import { fetchItemsMeta, ITEMS_API, ITEMS_KEY, META_KEY } from "./items-api";
import {
	ANY,
	ITEM_FILTER_DEFAULTS,
	ITEM_SORTS,
	type ItemFilters,
	isNarrowed,
	itemFilters,
	kindOf,
	MIN_QUERY_LENGTH,
	PAGE_SIZE,
	sortOf,
	stateOf,
	viewOf,
} from "./items-filters";
import { ItemsGrid } from "./items-grid";
import { ItemsTable } from "./items-table";
import { ItemRowsSkeleton } from "./list-states";
import { SubmissionPicker } from "./submission-picker";

const VIEWS = [
	{ icon: TableIcon, label: "Table", value: "table" },
	{ icon: LayoutGridIcon, label: "Cards", value: "grid" },
] as const;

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
				hint="Named by a contract, campaign or battle pass"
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
	const tabStop = chipTabStop(VIEWS, view);
	return (
		<div
			aria-label="View"
			className="flex shrink-0 gap-1 rounded-full bg-tint p-1"
			role="radiogroup"
		>
			{VIEWS.map((option, index) => (
				// biome-ignore lint/a11y/useSemanticElements: two icon buttons as a radio group, like the kit's filter chips
				<button
					aria-checked={view === option.value}
					aria-label={`${option.label} view`}
					className="flex size-8 items-center justify-center rounded-full text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-foreground aria-checked:text-background"
					key={option.value}
					onClick={() => onView(option.value)}
					onKeyDown={(event) => pickByKey(event, index)}
					role="radio"
					tabIndex={index === tabStop ? 0 : -1}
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

/** The shared bar: search, sort, type, rarity, kind and state. */
function ItemListBar({
	data,
	filters,
	onClear,
	setFilters,
	types,
}: {
	data: StaffItemPage | undefined;
	filters: ItemFilters;
	onClear: () => void;
	setFilters: SetItemFilters;
	types: readonly string[];
}) {
	return (
		<ListBar
			action={<FilterReset />}
			filters={itemFilters(filters, types, data?.counts.quality, setFilters)}
			onClear={onClear}
			search={{
				label: "Search items",
				min: MIN_QUERY_LENGTH,
				onChange: (q) => setFilters({ q }),
				placeholder: "Name, or an item id",
				remote: true,
				value: filters.q,
			}}
			shown={data?.total}
			sort={{
				...ITEM_SORTS,
				onChange: (sort) => setFilters({ sort }),
				value: sortOf(filters.sort),
			}}
		/>
	);
}

/** The items for the filters in the address, page after page. */
function useItemsPage(filters: ItemFilters) {
	const sort = sortOf(filters.sort);
	const state = stateOf(filters.state);
	const kind = kindOf(filters.kind);
	return useInfiniteQuery({
		getNextPageParam: (last: StaffItemPage) => nextPageParam(last),
		initialPageParam: 1,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<StaffItemPage>(ITEMS_API, {
				kind: kind === ANY ? undefined : kind,
				limit: PAGE_SIZE,
				page: pageParam,
				q: filters.q || undefined,
				quality: filters.quality || undefined,
				sort: sort === "name" ? undefined : sort,
				state: state === ANY ? undefined : state,
				type: filters.type || undefined,
			}),
		queryKey: [
			...ITEMS_KEY,
			"list",
			{ ...filters, q: filters.q, view: undefined },
		],
	});
}

/** Items: every store item, with search, filters, two views and bulk actions. */
export function ItemsManager({ viewerRole }: { viewerRole: string }) {
	const isRoot = hasRole(viewerRole, "root");
	const queryClient = useQueryClient();
	const [filters, setFilters] = useUrlFilters(ITEM_FILTER_DEFAULTS);
	const [bulk, setBulk] = useState<StaffItemBulkAction | null>(null);

	const meta = useQuery({
		queryFn: fetchItemsMeta,
		queryKey: META_KEY,
		staleTime: Number.POSITIVE_INFINITY,
	});
	const query = useItemsPage(filters);
	const { error, isFetching, isPending, refetch } = query;
	const data = query.data?.pages[0];
	const items = useMemo(
		() => uniqueItems(query.data?.pages, (row) => row.id),
		[query.data]
	);
	const selection = useItemSelection(items);
	const { selected } = selection;
	const clearFilters = () =>
		setFilters({ kind: "", q: "", quality: "", state: "", type: "" });

	return (
		<StaffPage
			actions={isRoot ? <RootActions /> : null}
			description="Every item of Titan: what it is, what it costs and who holds it. Open one to edit it."
			title="Items"
		>
			{data ? <ItemStats stats={data.stats} /> : null}
			<ItemListBar
				data={data}
				filters={filters}
				onClear={clearFilters}
				setFilters={setFilters}
				types={meta.data?.types ?? []}
			/>
			<div className="flex justify-end">
				<ViewSwitch
					onView={(next) => setFilters({ view: next })}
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
			{items.length > 0 ? (
				<InfiniteEnd count={items.length} noun="items" query={query} />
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
