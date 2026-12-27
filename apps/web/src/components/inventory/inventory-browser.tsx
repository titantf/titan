"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	filterBaseType,
	kindOfFilter,
	typeFilterName,
} from "@hype/contracts/item-type-filter";
import { PET_EGG_ITEM_TYPE, PET_ITEM_TYPE } from "@hype/contracts/pets";
import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyMedia,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { LockIcon, PackageIcon, XIcon } from "lucide-react";
import type { Route } from "next";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { type ReactNode, useState } from "react";
import { ArcadeAgeGate } from "@/components/age/arcade-age-gate";
import { PlayRewardPop } from "@/components/arcade/play-reward";
import { SITE_SHELF_HREF } from "@/components/commerce/shop-filters";
import { BackpackCosmetics } from "@/components/flair/backpack-cosmetics";
import {
	ItemGrid,
	ItemGridSkeleton,
	ItemTile,
} from "@/components/items/item-tile";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryState } from "@/components/site/query-state";
import { RememberedList } from "@/components/site/remembered-list";
import { useFlags } from "@/hooks/use-flags";
import { useSteadyHandler } from "@/hooks/use-steady-handler";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { ApiError } from "@/lib/api-client";
import { formatNumber } from "@/lib/format";
import {
	CHESTS,
	categoryFromParam,
	filtersFromParams,
	inventoryCategories,
	rememberedFilters,
	SITE_LOOK,
	withCategory,
} from "./category-url";
import { InventoryFilters } from "./grid-filters";
import { type GridView, isNarrowed } from "./grid-view";
import { useGroupItems } from "./group-items";
import { useDebounced } from "./hooks";
import { ModeAlert, ModeToggles, useQuickAction } from "./inventory-modes";
import {
	ItemWindows,
	openItem,
	useCopiesWindow,
	useInspecting,
} from "./item-windows";
import { LoadMoreItems } from "./load-more-items";
import { NewItemsBar, useNewItems } from "./new-items";
import type { InventoryMode, InventoryPage, InventoryRow } from "./types";
import { useScrollToShown, useShownItem } from "./use-asked-item";
import { useFiltersInAddress } from "./use-filters-in-address";
import { useItemPages } from "./use-item-pages";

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
	const t = useT();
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
	// "Show in inventory" lists every present, whatever was filtered before.
	const shown = useShownItem(() => {
		setFilters(filtersFromParams(new URLSearchParams()));
		if (fresh.only) {
			fresh.toggle();
		}
	});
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
		return <InventoryUnavailable error={error} />;
	}

	return (
		<PageContainer>
			<PageHeader
				actions={owner?.isOwner ? <ModeToggles mode={mode} /> : null}
				description={inventoryCount(head, t)}
				title={inventoryTitle(owner, t)}
			/>

			{owner?.isOwner ? <ModeAlert mode={mode} /> : null}

			<RememberedList
				choices="sort rarity book broken gender map tradable unusual shiny"
				className="block"
				go={(href) => {
					shown.clear();
					setFilters((now) => rememberedFilters(href, now));
				}}
				linkedBy="q category item new inspect copies show"
				name="inventory"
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
						looks={looks}
						news={<NewItemsBar items={fresh} />}
						onEveryItem={() => setFilters((now) => ({ ...now, item: "" }))}
						onPick={(row) => {
							shown.clear();
							return inspects
								? openItem(row, grouped, copies, fresh)
								: quick.run(row);
						}}
						pendingId={quick.pendingId}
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
		</PageContainer>
	);
}

/** The grid itself, with what it lists above it. */
function ItemsView({
	isMine,
	looks,
	news,
	onEveryItem,
	onPick,
	pendingId,
	query,
	shownId,
	view,
}: {
	isMine: boolean;
	/** The player's own site looks: how they look goes beside the grid. */
	looks: boolean;
	/** The "new items" bar. */
	news: ReactNode;
	onEveryItem: () => void;
	onPick: (row: InventoryRow) => void;
	/** The item a click is changing right now. */
	pendingId: string | undefined;
	query: ReturnType<typeof useItemPages>;
	/** "Show in inventory": this item is marked. */
	shownId: string;
	view: GridView;
}) {
	const t = useT();
	const pages = query.data?.pages;
	const items = pages?.flatMap((page) => page.items) ?? [];
	useScrollToShown(shownId, items, query);
	// The page renders on every letter of the search and every window; with its
	// new `onPick` each time, all the tiles read so far were drawn again (#1459).
	const pick = useSteadyHandler(onPick);
	const grouped = view.mode === "group";
	const type = filterBaseType(view.category);
	const looking = grouped || view.mode === "inspect";
	const list = (
		<>
			{isMine && looking && EGG_LISTS.has(type) ? (
				<EggKinds className="mb-4" />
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
					<NoItems looks={type === SITE_LOOK} narrowed={isNarrowed(view)} />
				}
				error={query.error}
				errorTitle={t("Couldn't load this inventory")}
				isEmpty={items.length === 0}
				loading={query.isPending}
				onRetry={() => query.refetch()}
				skeleton={<ItemGridSkeleton />}
			>
				<ItemGrid>
					{items.map((row, index) => (
						<ItemTile
							copyId={isMine ? row.id : undefined}
							count={grouped ? row.count : undefined}
							disabled={pendingId === row.id}
							favourite={row.favourite}
							item={row}
							key={row.id}
							onClick={() => pick(row)}
							priority={index < PRIORITY_TILES}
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

/** "120 items · 3 in games" under the title. */
function inventoryCount(head: InventoryPage | undefined, t: Translate): string {
	if (!head) {
		return t("Browse and manage your inventory.");
	}
	const count = formatNumber(head.summary.total);
	return head.owner.isOwner
		? t("{count} items · {held} in games", {
				count,
				held: formatNumber(head.summary.held),
			})
		: t("{count} items", { count });
}

/** The line above the grid: the type or the search, and how many. */
function resultText(
	categoryName: string,
	search: string,
	total: number | undefined,
	grouped: boolean,
	t: Translate
): string {
	const label = search
		? t('Results: "{search}" in {category}', { category: categoryName, search })
		: categoryName;
	if (total === undefined) {
		return label;
	}
	const count = formatNumber(total);
	if (!grouped) {
		return `${label} · ${count}`;
	}
	const kinds =
		total === 1
			? t("{count} different item", { count })
			: t("{count} different items", { count });
	return `${label} · ${kinds}`;
}

function inventoryTitle(
	owner: InventoryPage["owner"] | undefined,
	t: Translate
): string {
	if (!owner) {
		return t("Inventory");
	}
	return owner.isOwner
		? t("My Inventory")
		: t("{name}'s Inventory", { name: owner.name });
}

/** Only one item is listed (`?item=`, #1619): which one, and back to all. */
function OneItemChip({
	first,
	onClear,
	wanted,
}: {
	first: InventoryRow | undefined;
	onClear: () => void;
	wanted: string;
}) {
	const t = useT();
	return wanted ? (
		<Button
			aria-label={t("Show every item again")}
			className="h-7 rounded-full px-2.5 text-xs"
			onClick={onClear}
			size="sm"
			variant="secondary"
		>
			{first
				? t("Only {item}", { item: plainText(first.name) })
				: t("Only one item")}
			<XIcon aria-hidden className="size-3.5" />
		</Button>
	) : null;
}

function NoItems({ looks, narrowed }: { looks: boolean; narrowed: boolean }) {
	const t = useT();
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>
					{narrowed
						? t("No items match these filters.")
						: t("No items found of this item type.")}
				</EmptyTitle>
			</EmptyHeader>
			{looks && !narrowed ? (
				<Button
					nativeButton={false}
					render={<Link href={SITE_SHELF_HREF as Route} />}
					variant="outline"
				>
					{t("Browse them in the Shop")}
				</Button>
			) : null}
		</Empty>
	);
}

function InventoryUnavailable({ error }: { error: ApiError }) {
	const t = useT();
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
							? t("This inventory is private")
							: t("This inventory does not exist")}
					</EmptyTitle>
					<EmptyDescription>{error.message}</EmptyDescription>
				</EmptyHeader>
				<Button
					nativeButton={false}
					render={<Link href="/inventory/search" />}
					variant="outline"
				>
					{t("Search inventories")}
				</Button>
			</Empty>
		</PageContainer>
	);
}
