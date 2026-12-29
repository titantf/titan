"use client";

import {
	filterBaseType,
	kindOfFilter,
	typeFilterName,
} from "@hype/contracts/item-type-filter";
import { PET_EGG_ITEM_TYPE, PET_ITEM_TYPE } from "@hype/contracts/pets";
import dynamic from "next/dynamic";
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { ArcadeAgeGate } from "@/components/age/arcade-age-gate";
import { PlayRewardPop } from "@/components/arcade/play-reward";
import { BackpackCosmetics } from "@/components/flair/backpack-cosmetics";
import { ItemGrid, ItemGridSkeleton } from "@/components/items/item-tile";
import { MyPetsLink } from "@/components/pets/mine/my-pets-link";
import { firstLoadError, QueryState } from "@/components/site/query-state";
import { RememberedList } from "@/components/site/remembered-list";
import { useFlags } from "@/hooks/use-flags";
import { useSteadyHandler } from "@/hooks/use-steady-handler";
import { useT } from "@/i18n/provider";
import { ApiError } from "@/lib/api-client";
import {
	ANY,
	CHESTS,
	categoryFromParam,
	filtersFromParams,
	inventoryCategories,
	inventoryMemory,
	rememberedFilters,
	SITE_LOOK,
	withCategory,
} from "./category-url";
import { InventoryFilters } from "./grid-filters";
import { type GridView, isNarrowed } from "./grid-view";
import { useGroupItems } from "./group-items";
import { useDebounced } from "./hooks";
import { InventoryUnavailable, NoItems } from "./inventory-empty";
import { ModeAlert, ModeToggles, useQuickAction } from "./inventory-modes";
import { InventoryFrame, OneItemChip, resultText } from "./inventory-parts";
import { InventoryTile } from "./inventory-tile";
import {
	ItemWindows,
	openItem,
	useCopiesWindow,
	useInspecting,
} from "./item-windows";
import { LoadMoreItems } from "./load-more-items";
import { NewItemsBar, useNewItems } from "./new-items";
import type {
	InventoryMode,
	InventoryOwner,
	InventoryPage,
	InventoryRow,
} from "./types";
import { useScrollToShown, useShownItem } from "./use-asked-item";
import { useFiltersInAddress } from "./use-filters-in-address";
import { rowsOf, useItemPages } from "./use-item-pages";
import { useLinkedFilters } from "./use-linked-filters";

/* Opening chests loads when it is needed: only the Chests view of your own backpack. */
const ChestOpener = dynamic(
	() => import("./chest-opener").then((m) => m.ChestOpener),
	{ loading: () => <ItemGridSkeleton /> }
);

/* Your eggs, hatched a number at a time (#1997): the pet and egg lists only. */
const EggKinds = dynamic(
	() => import("@/components/pets/egg-kinds").then((m) => m.EggKinds),
	{ ssr: false }
);
const EGG_LISTS: ReadonlySet<string> = new Set([
	PET_EGG_ITEM_TYPE,
	PET_ITEM_TYPE,
]);

/** Tiles above the fold get eager, high-priority images. */
const PRIORITY_TILES = 4;

/** inventory.php + load_inventory_items.php */
export function InventoryBrowser({
	user,
	inProfile = false,
	mode = "inspect",
	initialPage,
}: {
	/** The Inventory tab of a profile (#3638): no page title of its own. */
	inProfile?: boolean;
	user: string;
	mode?: InventoryMode;
	/**
	 * First page of the default view (category Any, order 1, no search),
	 * fetched by the server page so the grid is in the first HTML.
	 */
	initialPage?: InventoryPage;
}) {
	const isMine = user === "me";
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
	// Your own looks stand beside how you look on the site (#1525).
	const looks =
		isMine && mode === "inspect" && filterBaseType(category) === SITE_LOOK;
	// Your own chests open right here (18+).
	const chests = isMine && mode === "inspect" && !minor && category === CHESTS;
	const inspecting = useInspecting();
	const copies = useCopiesWindow();
	const debouncedSearch = useDebounced(filters.search, 400);
	// Items that arrived since you last looked (#226).
	const fresh = useNewItems(
		isMine && mode === "inspect",
		inspecting,
		asked.fresh
	);
	const clearFilters = () => {
		setFilters(filtersFromParams(new URLSearchParams()));
		if (fresh.only) {
			fresh.toggle();
		}
	};
	// "Show in inventory" lists every present, whatever was filtered before.
	const shown = useShownItem(clearFilters);
	useLinkedFilters(
		params,
		{ fresh: fresh.only, item: filters.item },
		(linked) => {
			shown.clear();
			setFilters(linked);
			fresh.show(linked.fresh);
		}
	);
	const listMode = useListMode(mode, filters.item || shown.id);
	const grouped = listMode === "group";
	const view: GridView = {
		...filters,
		category,
		fresh: fresh.only,
		mode: listMode,
		presents: grouped,
		search: debouncedSearch,
	};
	useFiltersInAddress(view);
	// Chests come from their own list.
	const query = useItemPages(user, view, !chests, {
		mode,
		page: initialPage,
	});
	const first = query.data?.pages[0];
	if (first?.facets && first.facets !== facets) {
		setFacets(first.facets);
	}

	const quick = useQuickAction(mode);

	// The chests, without this query, still know whose inventory it is.
	const head = first ?? initialPage;
	const owner = head?.owner;
	const error = query.error instanceof ApiError ? query.error : null;
	const inspects = mode === "inspect" || !owner?.isOwner;

	if (error?.status === 403 || error?.status === 404) {
		return <InventoryUnavailable error={error} inProfile={inProfile} />;
	}

	const toggles = owner?.isOwner ? <ModeToggles mode={mode} /> : null;
	return (
		<InventoryFrame actions={toggles} head={head} inProfile={inProfile}>
			{owner?.isOwner ? <ModeAlert mode={mode} /> : null}

			<RememberedList
				{...inventoryMemory(inProfile)}
				className="block"
				go={(href) => {
					shown.clear();
					setFilters((now) => rememberedFilters(href, now));
				}}
				linkedBy="q category item new inspect copies show"
			>
				<InventoryFilters
					categories={inventoryCategories(isMine, owned)}
					category={category}
					facets={facets}
					filters={filters}
					found={first?.total}
					groups={mode === "inspect" && !chests}
					onCategory={(name) => {
						shown.clear();
						setCategory(name);
					}}
					onChange={(change) => {
						shown.clear();
						setFilters((now) => ({ ...now, ...change }));
					}}
					view={chests ? "chests" : "grid"}
				/>

				{chests ? (
					<ArcadeAgeGate stay>
						<ChestOpener
							onInspect={(id) => fresh.inspect(id, fresh.count > 0)}
						/>
					</ArcadeAgeGate>
				) : (
					<ItemsView
						isMine={isMine}
						leaving={quick.leaving}
						looks={looks}
						news={<NewItemsBar items={fresh} />}
						onEveryItem={() => setFilters((now) => ({ ...now, item: "" }))}
						onEverything={() => {
							shown.clear();
							clearFilters();
							setCategory(ANY);
						}}
						onPick={(row) => {
							shown.clear();
							return inspects
								? openItem(row, grouped, copies, fresh)
								: quick.run(row);
						}}
						owner={owner}
						query={query}
						shownId={shown.id}
						view={view}
					/>
				)}
			</RememberedList>

			<ItemWindows
				copies={copies}
				inspecting={inspecting}
				onInspect={fresh.inspect}
				user={user}
				view={view}
			/>
			{/* The XP an opened chest paid (#989). */}
			{isMine ? <PlayRewardPop /> : null}
		</InventoryFrame>
	);
}

/** The grid itself, with what it lists above it. */
function ItemsView({
	isMine,
	leaving,
	looks,
	news,
	onEveryItem,
	onEverything,
	onPick,
	owner,
	query,
	shownId,
	view,
}: {
	isMine: boolean;
	/** Items being sold or deleted by a click, or just gone that way. */
	leaving: ReadonlySet<string>;
	/** The player's own site looks: how they look goes beside the grid. */
	looks: boolean;
	/** The "new items" bar. */
	news: ReactNode;
	onEveryItem: () => void;
	/** Clears the type, the search and every filter. */
	onEverything: () => void;
	onPick: (row: InventoryRow) => void;
	/** Whose items these are; the page asked for by Steam ID can be your own. */
	owner: InventoryOwner | undefined;
	query: ReturnType<typeof useItemPages>;
	/** "Show in inventory": this item is marked. */
	shownId: string;
	view: GridView;
}) {
	const t = useT();
	const pages = query.data?.pages;
	const items = rowsOf(pages);
	useScrollToShown(shownId, items, query);
	// The page renders on every letter of the search and every window; with its
	// new `onPick` each time, all the tiles read so far were drawn again (#1459).
	const pick = useSteadyHandler(onPick);
	const grouped = view.mode === "group";
	const type = filterBaseType(view.category);
	const narrowed = isNarrowed(view);
	const looking = grouped || view.mode === "inspect";
	const list = (
		<>
			{isMine && looking && EGG_LISTS.has(type) ? (
				<EggKinds className="mb-4" />
			) : null}
			{isMine && type === PET_ITEM_TYPE ? (
				<MyPetsLink className="mb-4" />
			) : null}
			<div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
				<span className="text-muted-foreground text-xs">
					{resultText(
						typeFilterName(view.category),
						view.search,
						pages?.[0]?.total,
						grouped,
						t
					)}
				</span>
				<OneItemChip
					first={items[0]}
					onClear={onEveryItem}
					wanted={view.item}
				/>
				{news}
			</div>
			<QueryState
				empty={
					<NoItems
						looks={type === SITE_LOOK}
						narrowed={narrowed}
						onEverything={
							narrowed || view.category !== ANY ? onEverything : null
						}
						search={view.search}
					/>
				}
				error={firstLoadError(query)}
				errorTitle={t("Couldn't load this inventory")}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={<ItemGridSkeleton fill />}
			>
				<ItemGrid fill>
					{items.map((row, index) => (
						<InventoryTile
							grouped={grouped}
							key={row.id}
							leaving={leaving.has(row.id)}
							onPick={pick}
							owner={owner}
							priority={index < PRIORITY_TILES}
							row={row}
							selected={row.id === shownId}
						/>
					))}
				</ItemGrid>
			</QueryState>
			{/* Endless scroll: the next page loads as the grid's end comes near. */}
			<LoadMoreItems query={query} />
		</>
	);
	return looks ? (
		<BackpackCosmetics
			earned={!isNarrowed({ ...view, search: "" })}
			kind={kindOfFilter(view.category)?.id}
			search={view.search}
		>
			{list}
		</BackpackCosmetics>
	) : (
		list
	);
}

/** One tile per item (#1624), but not where a single item is asked for. */
function useListMode(mode: InventoryMode, item: string): GridView["mode"] {
	return useGroupItems() && mode === "inspect" && !item ? "group" : mode;
}
