"use client";

import type { CatalogPage } from "@hype/contracts/item-catalog-schemas";
import { PET_ITEM_TYPE } from "@hype/contracts/pets";
import { PETDEX_PATH } from "@hype/contracts/pets/picture";
import { cn } from "@hype/ui/lib/utils";
import {
	type InfiniteData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { type ReactNode, useCallback, useTransition } from "react";

import {
	InfiniteEnd,
	nextPageParam,
	uniqueItems,
} from "@/components/site/infinite-list";
import { useWantedUrl } from "@/components/site/wanted-url";
import { api } from "@/lib/api-client";
import { countLabel } from "@/lib/format";

import {
	CatalogError,
	CatalogNoResults,
	CatalogPastEnd,
} from "./catalog-states";
import { CatalogTile } from "./catalog-tile";
import { type CatalogNavigate, CatalogToolbar } from "./catalog-toolbar";
import type { CatalogPageData } from "./load-catalog";
import {
	type CatalogListState,
	catalogApiQuery,
	catalogListHref,
	catalogQuery,
	DEFAULT_LIST_STATE,
	isFiltered,
	parseCatalogState,
} from "./url-state";

/**
 * Tiles whose picture loads first (eager, high priority, preloaded): the
 * phone's first row, as in the shop (commerce/shop-grid.tsx). More of them
 * hold the phone's first paint back.
 */
const PRIORITY_TILES = 2;

/** Seconds a loaded page of the catalog stays fresh (the API's snapshot). */
const CATALOG_FRESH_MS = 60_000;

/**
 * The catalog for one URL state as an endless list (#873): the server sends
 * the first page, the next ones load as the end of the grid nears the
 * screen. Back and Forward bring back every loaded page and the spot.
 */
function useCatalogList(
	state: CatalogListState,
	first?: CatalogPage
): UseInfiniteQueryResult<InfiniteData<CatalogPage>> {
	return useInfiniteQuery({
		getNextPageParam: nextPageParam,
		initialData: first
			? { pageParams: [first.page], pages: [first] }
			: undefined,
		initialPageParam: state.page,
		queryFn: ({ pageParam }) =>
			api.get<CatalogPage>(
				"/api/items/catalog",
				catalogApiQuery({ ...state, page: Number(pageParam) })
			),
		queryKey: ["items", "catalog", "list", catalogQuery(state)],
		staleTime: CATALOG_FRESH_MS,
	});
}

/**
 * /items: search, sort and filters over a grid of every item definition,
 * endless. Filters and sort are navigations (kept in the URL, so Back and
 * Forward work), during which the old grid stays, dimmed.
 */
export function CatalogBrowser({
	data,
	pets,
	state,
}: {
	data: CatalogPageData;
	/** The pets that match the search, which are in the Petdex (#3608). */
	pets?: ReactNode;
	state: CatalogListState;
}) {
	const router = useRouter();
	const [retrying, startTransition] = useTransition();
	const { go, pending } = useWantedUrl();
	const list = useCatalogList(state, data.ok ? data.page : undefined);

	const navigate = useCallback<CatalogNavigate>(
		(patch, { replace = false } = {}) => {
			if (patch.type === PET_ITEM_TYPE) {
				go(() => PETDEX_PATH, { push: true, scroll: true });
				return;
			}
			go(
				({ searchParams }) =>
					catalogListHref(
						parseCatalogState(Object.fromEntries(searchParams)),
						patch
					),
				{ push: !replace }
			);
		},
		[go]
	);

	if (!data.ok) {
		return (
			<CatalogError
				message={data.message}
				onRetry={() => startTransition(() => router.refresh())}
				retrying={retrying}
			/>
		);
	}

	// No server page (an error) means no `initialData`, so this can be empty.
	const pages = list.data?.pages ?? [data.page];
	const page = pages[0] ?? data.page;
	const items = uniqueItems(pages, (item) => item.id);
	const filtered = isFiltered(state);
	const lastPage = pages.at(-1)?.page ?? page.page;
	const noItems =
		page.total > 0 ? (
			<CatalogPastEnd onFirst={() => navigate({ page: 1 })} />
		) : (
			<CatalogNoResults
				onClear={() => navigate({ ...DEFAULT_LIST_STATE, sort: state.sort })}
				q={state.q}
			/>
		);
	return (
		<div className="space-y-6">
			<CatalogToolbar
				facets={page.facets}
				navigate={navigate}
				state={state}
				total={page.total}
			/>
			{pets}
			<section
				aria-busy={pending}
				aria-labelledby="catalog-results-title"
				className={cn(
					"space-y-4 transition-opacity motion-reduce:transition-none",
					pending && "opacity-60"
				)}
			>
				<div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
					<h2
						className="font-display font-extrabold text-lg uppercase leading-none sm:text-xl"
						id="catalog-results-title"
					>
						{filtered ? "Results" : "All items"}
					</h2>
					<p
						aria-live="polite"
						className="text-muted-foreground text-sm"
						role="status"
					>
						{countLabel(page.total, "item")}
					</p>
				</div>
				{items.length === 0 && !pets ? (
					noItems
				) : (
					<ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 md:grid-cols-4 xl:grid-cols-6">
						{items.map((item, index) => (
							<li className="flex" key={item.id}>
								<CatalogTile
									item={item}
									priority={page.page === 1 && index < PRIORITY_TILES}
								/>
							</li>
						))}
					</ul>
				)}
				{items.length > 0 ? (
					<InfiniteEnd
						count={items.length}
						nextHref={catalogListHref(state, { page: lastPage + 1 })}
						query={list}
						skeletonClassName="h-56 rounded-xl"
					/>
				) : null}
			</section>
		</div>
	);
}
