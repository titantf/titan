"use client";

import { cn } from "@hype/ui/lib/utils";
import { useCallback, useState } from "react";

import { ListSearchBox } from "@/components/items/picker/list-bar";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { RememberedList } from "@/components/site/remembered-list";
import { useSectionVisit } from "@/hooks/use-news";

import { type InitialShelves, ShopShelves } from "./front/shop-shelves";
import { SeasonalLink } from "./seasonal/seasonal-link";
import { type ShopWindow, useShopAddress } from "./shop-address";
import { ShopBrowse } from "./shop-browse";
import { ShopDialogs } from "./shop-dialogs";
import {
	DEFAULT_SHOP_FILTERS,
	favouritesParam,
	kindParam,
	namesCategory,
	parseShopFilters,
	type ShopFilters,
} from "./shop-filters";
import { CartButton } from "./shop-grid";
import {
	type ShopGridView,
	sameFilters,
	useSettledSearch,
} from "./shop-list-hooks";
import type { Paged, ShopItem } from "./types";

/**
 * /shop. A plain link opens the front page (#1423): today's deals, the daily
 * drop, the new and the popular items, then the whole catalogue. A link to a
 * category, a search, a sort, a page or an item opens on the catalogue.
 */
export function ShopView({
	initialChosen = false,
	initialFavourites = false,
	initialFilters = DEFAULT_SHOP_FILTERS,
	initialData,
	initialItem = null,
	initialKind = null,
	initialLook = null,
	onAddress,
	shelves,
}: {
	/** The URL names a category: a search keeps it. */
	initialChosen?: boolean;
	/** The URL shows only the player's favourites. */
	initialFavourites?: boolean;
	initialFilters?: ShopFilters;
	/** The item a shared link opens (`?item=`, #1429). */
	initialItem?: string | null;
	/** The kind of Site Look the URL opens (`?kind=hat`). */
	initialKind?: string | null;
	/** The site look item the URL opens (`?look=flair:hat-party`). */
	initialLook?: string | null;
	/**
	 * Catalogue page for `initialFilters`, fetched by the server page: the
	 * grid (and the LCP image) is in the first HTML instead of waiting for
	 * hydration and a browser request.
	 */
	initialData?: Paged<ShopItem>;
	/** Told what the address opens that this view wrote (shop-start.tsx). */
	onAddress: (link: string) => void;
	/** The front page's shelves; left out when the URL opens the catalogue. */
	shelves?: InitialShelves;
}) {
	const [view, setView] = useState<ShopGridView>({
		...initialFilters,
		chosen: initialChosen,
		favourites: initialFavourites,
		kind: initialKind,
	});
	const [text, setText] = useState(initialFilters.search);
	const [inspect, setInspect] = useState(initialItem);
	const [look, setLook] = useState(initialLook);
	const change = useCallback(
		(patch: Partial<ShopGridView>) => setView((v) => ({ ...v, ...patch })),
		[]
	);
	/** Shows the saved category and order, or the default ones (#1623). */
	const open = (href: string) => {
		const params = Object.fromEntries(
			new URL(href, window.location.origin).searchParams
		);
		const { category, order } = parseShopFilters(params);
		change({
			category,
			chosen: namesCategory(params),
			favourites: favouritesParam(params),
			kind: kindParam(params),
			order,
			page: 1,
		});
	};
	/** Every item again, in the order chosen: the search box empties too. */
	const openEverything = () => {
		setText("");
		change({
			category: "Any",
			chosen: true,
			favourites: false,
			kind: null,
			page: 1,
			search: "",
		});
	};
	useSettledSearch(text, view, change);
	const showView = useCallback((next: ShopGridView) => {
		setView(next);
		setText(next.search);
	}, []);
	const showWindow = useCallback((next: ShopWindow) => {
		setInspect(next.item);
		setLook(next.look);
	}, []);
	useShopAddress({
		onAddress,
		onView: showView,
		onWindow: showWindow,
		view,
		window: { item: inspect, look },
	});
	const newIds = useSectionVisit("shop");

	const isInitialView =
		view.kind === initialKind && sameFilters(initialFilters, view);
	// A search shows its results, without the shelves above them.
	const front = text.trim() === "" ? shelves : undefined;

	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={
					<>
						<SeasonalLink initial={shelves?.seasonal} />
						<CartButton />
					</>
				}
				description="Buy cosmetics, consumables and more with credits."
				title="Shop"
			/>
			<div className={cn(front ? "space-y-8 md:space-y-9" : "space-y-3")}>
				<search className="flex">
					<ListSearchBox
						onChange={setText}
						placeholder="Search name or type"
						value={text}
					/>
				</search>
				{front ? (
					<ShopShelves initial={front} newIds={newIds} onInspect={setInspect} />
				) : null}
				<RememberedList
					choices="category order kind favourites"
					className="block"
					go={open}
					linkedBy="q look item"
					name="shop"
				>
					<ShopBrowse
						initialData={isInitialView ? initialData : undefined}
						newIds={newIds}
						onChange={change}
						onEverything={openEverything}
						onInspect={setInspect}
						onLook={setLook}
						titled={front !== undefined}
						view={view}
					/>
				</RememberedList>
			</div>
			<ShopDialogs
				inspect={inspect}
				look={look}
				onInspect={setInspect}
				onLook={setLook}
			/>
		</PageContainer>
	);
}
