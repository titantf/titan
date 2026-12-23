"use client";

import { Input } from "@hype/ui/components/input";
import { cn } from "@hype/ui/lib/utils";
import { SearchIcon } from "lucide-react";
import { useCallback, useState } from "react";

import { PageContainer, PageHeader } from "@/components/site/page-header";
import { useSectionVisit } from "@/hooks/use-news";

import { type InitialShelves, ShopShelves } from "./front/shop-shelves";
import { ShopBrowse } from "./shop-browse";
import { ShopDialogs } from "./shop-dialogs";
import { DEFAULT_SHOP_FILTERS, type ShopFilters } from "./shop-filters";
import { CartButton } from "./shop-grid";
import {
	type ShopGridView,
	sameFilters,
	useSettledSearch,
	useShopUrl,
} from "./shop-list-hooks";
import type { Paged, ShopItem } from "./types";

/**
 * /shop. A plain link opens the front page (#1423): today's deals, the daily
 * drop, the new and the popular items, then the whole catalogue. A link to a
 * category, a search, a sort, a page or an item opens on the catalogue.
 */
export function ShopView({
	initialChosen = false,
	initialFilters = DEFAULT_SHOP_FILTERS,
	initialData,
	initialItem = null,
	initialKind = null,
	initialLook = null,
	shelves,
}: {
	/** The URL names a category: a search keeps it. */
	initialChosen?: boolean;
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
	/** The front page's shelves; left out when the URL opens the catalogue. */
	shelves?: InitialShelves;
}) {
	const [view, setView] = useState<ShopGridView>({
		...initialFilters,
		chosen: initialChosen,
		kind: initialKind,
	});
	const [text, setText] = useState(initialFilters.search);
	const [inspect, setInspect] = useState(initialItem);
	const [look, setLook] = useState(initialLook);
	const change = useCallback(
		(patch: Partial<ShopGridView>) => setView((v) => ({ ...v, ...patch })),
		[]
	);
	useSettledSearch(text, view, change);
	useShopUrl(view, look);
	const newIds = useSectionVisit("shop");

	const isInitialView =
		view.kind === initialKind && sameFilters(initialFilters, view);
	// A search shows its results, without the shelves above them.
	const front = text.trim() === "" ? shelves : undefined;

	return (
		<PageContainer className="max-w-7xl">
			<PageHeader
				actions={<CartButton />}
				description="Buy cosmetics, consumables and more with credits."
				title="Shop"
			/>
			<div className={cn(front ? "space-y-8 md:space-y-9" : "space-y-3")}>
				<div className="relative">
					<SearchIcon className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
					<Input
						aria-label="Search items"
						className="h-10 pl-9"
						onChange={(e) => setText(e.target.value)}
						placeholder="Search items…"
						value={text}
					/>
				</div>
				{front ? (
					<ShopShelves initial={front} newIds={newIds} onInspect={setInspect} />
				) : null}
				<ShopBrowse
					initialData={isInitialView ? initialData : undefined}
					newIds={newIds}
					onChange={change}
					onInspect={setInspect}
					onLook={setLook}
					titled={front !== undefined}
					view={view}
				/>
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
