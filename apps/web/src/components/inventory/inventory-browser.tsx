"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import {
	type InfiniteData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { LockIcon, PackageIcon } from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArcadeAgeGate } from "@/components/age/arcade-age-gate";
import { PlayRewardPop } from "@/components/arcade/play-reward";
import { useOpenedOnce } from "@/components/core/lazy-dialog";
import { BackpackCosmetics } from "@/components/flair/backpack-cosmetics";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryState } from "@/components/site/query-state";
import { useFlags } from "@/hooks/use-flags";
import { useMe } from "@/hooks/use-me";
import { ApiError, api } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import {
	CHESTS,
	COSMETICS,
	categoryFromParam,
	filtersFromParams,
	type GridFilters,
	inventoryCategories,
	withCategory,
	withFilters,
} from "./category-url";
import { InventoryFilters } from "./grid-filters";
import {
	type GridView,
	isFirstView,
	isNarrowed,
	nextPageOf,
	pageParams,
} from "./grid-view";
import { INVENTORY_KEY, useDebounced } from "./hooks";
import { ModeAlert, ModeToggles, useQuickAction } from "./inventory-modes";
import { ItemGrid, ItemGridSkeleton, ItemTile } from "./item-tile";
import { LoadMoreItems } from "./load-more-items";
import { NewItemsBar, useNewItems } from "./new-items";
import type { InventoryMode, InventoryPage, InventoryRow } from "./types";

/* The inspect dialog (and its owner actions) loads the first time it opens. */
const InspectDialog = dynamic(
	() => import("./inspect-dialog").then((m) => m.InspectDialog),
	{ ssr: false }
);

/* So does opening chests: only the Chests view of your own backpack. */
const ChestOpener = dynamic(
	() => import("./chest-opener").then((m) => m.ChestOpener),
	{ loading: () => <ItemGridSkeleton /> }
);

/**
 * Writes the search, the sort and the filters into the address, so Back from
 * an item's history page (or a reload) shows the same items again (#1473).
 */
function useFiltersInAddress({
	fresh,
	order,
	quality,
	search,
	tradable,
}: GridFilters) {
	const pathname = usePathname();
	// Following a link to another mode drops them from the address: put back.
	const params = useSearchParams().toString();
	useEffect(() => {
		const written = filtersFromParams(new URLSearchParams(params));
		const query = withFilters(params, {
			fresh,
			order,
			quality,
			search,
			tradable,
		});
		if (
			window.location.pathname === pathname &&
			query !== withFilters(params, written)
		) {
			window.history.replaceState(null, "", `${pathname}${query}`);
		}
	}, [fresh, order, params, pathname, quality, search, tradable]);
}

/** The grid's items, page by page; the server page's first page to start with. */
const useItemPages = (
	user: string,
	view: GridView,
	enabled: boolean,
	initialPage: InventoryPage | undefined
) =>
	useInfiniteQuery({
		enabled,
		getNextPageParam: nextPageOf,
		initialData:
			initialPage && isFirstView(view)
				? { pageParams: [1], pages: [initialPage] }
				: undefined,
		initialPageParam: 1,
		queryFn: ({ pageParam }) =>
			api.get<InventoryPage>(
				`/api/inventory/users/${encodeURIComponent(user)}/items`,
				pageParams(view, pageParam)
			),
		queryKey: [...INVENTORY_KEY, "items", user, view],
		// `initialData` is optional: the result can still be pending.
	}) as UseInfiniteQueryResult<InfiniteData<InventoryPage>>;

/** Tiles above the fold get eager, high-priority images. */
const PRIORITY_TILES = 4;

/** inventory.php + load_inventory_items.php */

export function InventoryBrowser({
	user,
	mode = "inspect",
	initialPage,
}: {
	user: string;
	mode?: InventoryMode;
	/**
	 * First page of the default view (category Any, order 1, no search),
	 * fetched by the server page so the grid is in the first HTML.
	 */
	initialPage?: InventoryPage;
}) {
	const isMine = user === "me";
	const { data: me } = useMe();
	const { minor } = useFlags();
	// The address holds the category (?category=Chest) and the filters:
	// linkable, and they survive a reload and Back. Next passes replaceState
	// on to useSearchParams.
	const pathname = usePathname();
	const params = useSearchParams();
	const [asked] = useState(() => filtersFromParams(params));
	const [filters, setFilters] = useState(asked);
	// What each filter would list. Kept while the next view loads, so the
	// counts and the chips stay put.
	const [facets, setFacets] = useState(initialPage?.facets);
	const owned = facets?.types.map(({ value }) => value);
	const category = categoryFromParam(params.get("category"), isMine, owned);
	const setCategory = (name: string) =>
		window.history.replaceState(
			null,
			"",
			`${pathname}${withCategory(params.toString(), name)}`
		);
	const cosmetics = category === COSMETICS;
	// Your own chests open right here (18+).
	const chests = isMine && mode === "inspect" && !minor && category === CHESTS;
	const [inspecting, setInspecting] = useState<string | null>(null);
	const inspectMounted = useOpenedOnce(inspecting !== null);
	const debouncedSearch = useDebounced(filters.search, 400);
	// Items that arrived since you last looked (#226).
	const fresh = useNewItems(
		isMine && mode === "inspect",
		setInspecting,
		asked.fresh
	);
	const view: GridView = {
		...filters,
		category,
		fresh: fresh.only,
		mode,
		search: debouncedSearch,
	};
	useFiltersInAddress(view);
	// Cosmetics come from the Flair API, chests from their own list.
	const query = useItemPages(user, view, !(cosmetics || chests), initialPage);
	const first = query.data?.pages[0];
	if (first?.facets && first.facets !== facets) {
		setFacets(first.facets);
	}

	const quick = useQuickAction(mode);

	// The views without this query still know whose inventory it is.
	const head = first ?? initialPage;
	const owner = head?.owner;
	const items = query.data?.pages.flatMap((p) => p.items) ?? [];
	const error = query.error instanceof ApiError ? query.error : null;
	const categoryName = itemTypeName(category);
	const resultLabel = resultText(categoryName, debouncedSearch, first?.total);
	const inspects = mode === "inspect" || !owner?.isOwner;
	const pick = (row: InventoryRow) =>
		inspects ? fresh.inspect(row.id, row.unseen === true) : quick.mutate(row);

	if (error?.status === 403 || error?.status === 404) {
		return <InventoryUnavailable error={error} />;
	}

	return (
		<PageContainer>
			<PageHeader
				actions={owner?.isOwner ? <ModeToggles mode={mode} /> : null}
				description={inventoryCount(head)}
				title={inventoryTitle(owner)}
			/>

			{owner?.isOwner ? <ModeAlert mode={mode} /> : null}

			<InventoryFilters
				categories={inventoryCategories(isMine, owned)}
				category={category}
				facets={facets}
				filters={filters}
				found={first?.total}
				onCategory={setCategory}
				onChange={(change) => setFilters((now) => ({ ...now, ...change }))}
				view={gridKind(chests, cosmetics)}
			/>

			{cosmetics ? (
				<BackpackCosmetics
					owner={me?.profile?.steamId ?? ""}
					search={debouncedSearch}
				/>
			) : null}
			{chests ? (
				<ArcadeAgeGate stay>
					<ChestOpener onInspect={(id) => fresh.inspect(id, fresh.count > 0)} />
				</ArcadeAgeGate>
			) : null}
			{cosmetics || chests ? null : (
				<>
					<div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
						<span className="text-muted-foreground text-xs">{resultLabel}</span>
						<NewItemsBar items={fresh} />
					</div>
					<QueryState
						empty={<NoItems narrowed={isNarrowed(view)} />}
						error={query.error}
						errorTitle="Couldn't load this inventory"
						isEmpty={items.length === 0}
						loading={query.isPending}
						onRetry={() => query.refetch()}
						skeleton={<ItemGridSkeleton />}
					>
						<ItemGrid>
							{items.map((row, index) => (
								<ItemTile
									count={mode === "group" ? row.count : undefined}
									disabled={quick.isPending && quick.variables?.id === row.id}
									favourite={row.favourite}
									item={row}
									key={row.id}
									onClick={() => pick(row)}
									priority={index < PRIORITY_TILES}
								/>
							))}
						</ItemGrid>
					</QueryState>
					{/* Endless scroll: the next page loads as the grid's end comes near. */}
					<LoadMoreItems query={query} />
				</>
			)}

			{inspectMounted ? (
				<InspectDialog
					id={inspecting}
					onOpenChange={(open) => (open ? null : setInspecting(null))}
				/>
			) : null}
			{/* The XP an opened chest paid (#989). */}
			{isMine ? <PlayRewardPop /> : null}
		</PageContainer>
	);
}

/** Chests and Cosmetics are lists of their own; the rest is the grid. */
function gridKind(chests: boolean, cosmetics: boolean) {
	if (chests) {
		return "chests";
	}
	return cosmetics ? "cosmetics" : "grid";
}

/** "120 items · 3 in games" under the title. */
function inventoryCount(head: InventoryPage | undefined): string {
	if (!head) {
		return "Browse and manage your inventory.";
	}
	const total = `${formatNumber(head.summary.total)} items`;
	return head.owner.isOwner
		? `${total} · ${formatNumber(head.summary.held)} in games`
		: total;
}

/** The line above the grid: the type or the search, and how many. */
function resultText(
	categoryName: string,
	search: string,
	total: number | undefined
): string {
	const label = search
		? `Results: "${search}" in ${categoryName}`
		: categoryName;
	return total === undefined ? label : `${label} · ${formatNumber(total)}`;
}

function inventoryTitle(owner: InventoryPage["owner"] | undefined): string {
	if (!owner) {
		return "Inventory";
	}
	return owner.isOwner ? "My Inventory" : `${owner.name}'s Inventory`;
}

function NoItems({ narrowed }: { narrowed: boolean }) {
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>
					{narrowed
						? "No items match these filters."
						: "No items found of this item type."}
				</EmptyTitle>
			</EmptyHeader>
		</Empty>
	);
}

function InventoryUnavailable({ error }: { error: ApiError }) {
	const isPrivate = error.status === 403;
	return (
		<PageContainer>
			<Empty className="border border-dashed">
				<EmptyHeader>
					<EmptyMedia variant="icon">
						{isPrivate ? <LockIcon /> : <PackageIcon />}
					</EmptyMedia>
					<EmptyTitle>
						{isPrivate
							? "This inventory is private"
							: "This inventory does not exist"}
					</EmptyTitle>
					<EmptyDescription>{error.message}</EmptyDescription>
				</EmptyHeader>
				<Button
					nativeButton={false}
					render={<Link href="/inventory/search" />}
					variant="outline"
				>
					Search inventories
				</Button>
			</Empty>
		</PageContainer>
	);
}
