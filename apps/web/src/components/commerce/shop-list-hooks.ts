"use client";

import {
	type InfiniteData,
	keepPreviousData,
	type UseInfiniteQueryResult,
	useInfiniteQuery,
} from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { nextPageParam, uniqueItems } from "@/components/site/infinite-list";
import { api } from "@/lib/api-client";

import {
	impliedCategory,
	listsCatalogue,
	PLUS_KIND,
	type ShopFilters,
	SITE_LOOK_CATEGORY,
	shopFiltersQuery,
	shopItemsQuery,
} from "./shop-filters";
import { SITE_PERK_ITEMS, searchSiteShop } from "./site-shop";
import type { Paged, ShopItem } from "./types";

const LEADING_QUESTION = /^\?/;

/** What the grid shows; `search` is the settled search. */
export interface ShopGridView extends ShopFilters {
	/** The category was picked (in the URL or a chip): a search keeps it. */
	chosen: boolean;
	/** The kind of Site Look shown, null for all. */
	kind: string | null;
}

/**
 * Settles the search box 400 ms after the last key: back to page 1. While no
 * category is chosen, the list follows the one the search implies.
 */
export function useSettledSearch(
	text: string,
	view: ShopGridView,
	change: (patch: Partial<ShopGridView>) => void
) {
	const { category, chosen, search } = view;
	useEffect(() => {
		const next = text.trim();
		if (next === search) {
			return;
		}
		const t = setTimeout(() => {
			const follows = !chosen && category === impliedCategory(search);
			change({
				category: follows ? impliedCategory(next) : category,
				page: 1,
				search: next,
			});
		}, 400);
		return () => clearTimeout(t);
	}, [text, category, chosen, search, change]);
}

/**
 * Keeps the URL in sync so filtered views can be shared and survive Back.
 * The history API, not router.replace: the shop query already fetches the
 * page, and a router navigation would re-run the server page and its
 * catalogue fetch on every filter change (profile-tabs.tsx does the same).
 */
export function useShopUrl(view: ShopGridView, look: string | null) {
	const pathname = usePathname();
	useEffect(() => {
		const qs = shopFiltersQuery(view, look, view.kind, view.chosen);
		if (qs === window.location.search.replace(LEADING_QUESTION, "")) {
			return;
		}
		window.history.replaceState(
			window.history.state,
			"",
			`${pathname}${qs ? `?${qs}` : ""}`
		);
	}, [view, look, pathname]);
}

/** Whether two sets of shop filters ask for the same catalogue page. */
export function sameFilters(a: ShopFilters, b: ShopFilters) {
	return (
		a.category === b.category &&
		a.search === b.search &&
		a.order === b.order &&
		a.page === b.page
	);
}

/**
 * The Titan+ perks to show: those of the Site Look category (its Titan+
 * chip, or the end of the whole list), and the ones a search in "Any" finds.
 */
export function shownPerks({
	category,
	ended,
	kind,
	search,
}: {
	category: string;
	/** The catalogue's own list is all shown. */
	ended: boolean;
	kind: string | null;
	search: string;
}) {
	const listed =
		category === SITE_LOOK_CATEGORY &&
		(kind === PLUS_KIND || (kind === null && ended));
	if (listed || (search && category === "Any")) {
		return searchSiteShop(search, SITE_PERK_ITEMS);
	}
	return [];
}

/**
 * Endless scroll (#873): `page` is where the list starts (1 unless an old
 * numbered link or the no-script "Load more" asked for a later one); the
 * pages after it load as the list end nears the screen.
 */
export function useShopList({
	category,
	initialData,
	kind,
	order,
	page,
	search,
}: {
	category: string;
	initialData: Paged<ShopItem> | undefined;
	/** The kind of Site Look shown, null for all. */
	kind: string | null;
	order: ShopFilters["order"];
	page: number;
	search: string;
}) {
	const list = useInfiniteQuery({
		enabled: listsCatalogue({ category }, kind),
		getNextPageParam: nextPageParam,
		initialData: initialData
			? { pageParams: [page], pages: [initialData] }
			: undefined,
		initialPageParam: page,
		placeholderData: keepPreviousData,
		queryFn: ({ pageParam }) =>
			api.get<Paged<ShopItem>>(
				"/api/commerce/shop/items",
				shopItemsQuery(
					{ category, order, page: Number(pageParam), search },
					kind
				)
			),
		queryKey: ["commerce", "shop", "list", category, kind, search, order, page],
		// `initialData` is optional: the result can still be pending.
	}) as UseInfiniteQueryResult<InfiniteData<Paged<ShopItem>>>;
	const pages = list.data?.pages;
	const data = pages
		? {
				items: uniqueItems(pages, (item) => item.id),
				total: pages[0]?.total ?? 0,
			}
		: undefined;
	return {
		data,
		lastPage: pages?.at(-1)?.page ?? page,
		list,
	};
}
