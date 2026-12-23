"use client";

import { OptionSelect } from "@hype/ui/components/option-select";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { type ComponentProps, type ReactNode, useState } from "react";

import { InfiniteEnd } from "@/components/site/infinite-list";
import { PhoneFilters } from "@/components/site/phone-filters";
import { SectionTitle } from "@/components/supply/section-title";
import { useMe } from "@/hooks/use-me";

import { useShopFavourites } from "./favourites";
import { ShopChips, shopSummary } from "./shop-chips";
import {
	DEFAULT_SHOP_FILTERS,
	PLUS_KIND,
	SHOP_ORDERS,
	SITE_LOOK_CATEGORY,
	shopFiltersQuery,
} from "./shop-filters";
import { ShopGrid } from "./shop-grid";
import { type ShopGridView, shownPerks, useShopList } from "./shop-list-hooks";
import { pickSiteShopGroup, SITE_SHOP_ITEMS } from "./site-shop";
import type { Paged, ShopItem } from "./types";

// The Site Look category's kind chips, and the Titan+ perks listed with it:
// chunks of their own, loaded there or by a search that finds a perk.
const SiteKindChips = dynamic(() =>
	import("./site-shop-shelf").then((m) => m.SiteKindChips)
);
const SiteShopShelf = dynamic(
	() => import("./site-shop-shelf").then((m) => m.SiteShopShelf),
	{ ssr: false }
);

/** The Titan+ perks that fit the view; nothing when none does. */
function PerkShelf(props: ComponentProps<typeof SiteShopShelf>) {
	return props.items.length === 0 ? null : <SiteShopShelf {...props} />;
}

/** The section around the catalogue, with a title of its own when `titled`. */
function BrowseSection({
	titled,
	children,
}: {
	titled: boolean;
	children: ReactNode;
}) {
	return (
		<section
			aria-label={titled ? undefined : "Shop items"}
			aria-labelledby={titled ? "shop-browse" : undefined}
			className="scroll-mt-20 space-y-3"
			id="browse"
		>
			{titled ? (
				<SectionTitle id="shop-browse" title="Browse everything" />
			) : null}
			{children}
		</section>
	);
}

/** The whole catalogue: the category chips, the sort and the grid. */
export function ShopBrowse({
	view,
	initialData,
	newIds,
	titled,
	onChange,
	onInspect,
	onLook,
}: {
	view: ShopGridView;
	/** Catalogue page for `view`, when the server page fetched it. */
	initialData: Paged<ShopItem> | undefined;
	/** Items that came since the player's last visit (#1559). */
	newIds: ReadonlySet<string>;
	/** Under the front page's shelves: with a title of its own. */
	titled: boolean;
	onChange: (patch: Partial<ShopGridView>) => void;
	onInspect: (itemId: string) => void;
	onLook: (look: string) => void;
}) {
	const { category, chosen, kind, order, page, search } = view;
	const { data: me } = useMe();
	const pathname = usePathname();
	const [favouritesOnly, setFavouritesOnly] = useState(false);
	const favourites = useShopFavourites();

	// The kind chips (#933), in the Site Look category only.
	const siteLooks = category === SITE_LOOK_CATEGORY && !favouritesOnly;
	const shownKind = category === SITE_LOOK_CATEGORY ? kind : null;
	const { group, groups } = pickSiteShopGroup(
		SITE_SHOP_ITEMS,
		shownKind,
		siteLooks
	);
	const { data, lastPage, list } = useShopList({
		category,
		initialData,
		kind: shownKind,
		order,
		page,
		search,
	});

	const perks = favouritesOnly
		? []
		: shownPerks({
				category,
				ended: Boolean(data) && !list.hasNextPage,
				kind: shownKind,
				search,
			});
	// The Titan+ chip: perks only, which are not in the catalogue.
	const perksOnly = siteLooks && shownKind === PLUS_KIND;

	const shownState = favouritesOnly
		? {
				data: favourites.data?.items,
				error: favourites.error,
				loading: favourites.isPending,
				retry: () => favourites.refetch(),
			}
		: {
				data: data?.items,
				error: list.error,
				loading: list.isPending,
				retry: () => list.refetch(),
			};

	const chipProps = {
		category,
		favouriteCount: favourites.data?.itemIds.length ?? null,
		favouritesOnly,
		onCategory: (c: string) => {
			onChange({ category: c, chosen: true, kind: null, page: 1 });
			setFavouritesOnly(false);
		},
		onFavourites: () => setFavouritesOnly((on) => !on),
		signedIn: Boolean(me),
	};

	return (
		<BrowseSection titled={titled}>
			<div className="hidden md:block">
				<ShopChips {...chipProps} />
			</div>
			<div className="flex flex-wrap items-center justify-between gap-2">
				<PhoneFilters
					active={Number(
						favouritesOnly || category !== DEFAULT_SHOP_FILTERS.category
					)}
					onClear={() => {
						onChange({
							category: DEFAULT_SHOP_FILTERS.category,
							chosen: false,
							page: 1,
						});
						setFavouritesOnly(false);
					}}
					showLabel="Show items"
				>
					<ShopChips {...chipProps} wrap />
				</PhoneFilters>
				<p className="text-muted-foreground text-sm max-md:order-last max-md:w-full">
					{shopSummary({
						category,
						favouritesOnly,
						search,
						total: perksOnly ? perks.length : (data?.total ?? null),
					})}
				</p>
				{perksOnly ? null : (
					<OptionSelect
						aria-label="Sort items"
						className="h-7 w-44"
						onValueChange={(v) => onChange({ order: v, page: 1 })}
						options={SHOP_ORDERS}
						value={order}
					/>
				)}
			</div>
			{groups.length > 1 ? (
				<SiteKindChips
					group={group}
					groups={groups}
					onGroup={(next) => onChange({ kind: next, page: 1 })}
				/>
			) : null}
			{siteLooks ? null : <PerkShelf items={perks} onOpen={onLook} />}
			{perksOnly ? null : (
				<ShopGrid
					below={titled}
					faded={list.isPlaceholderData && !favouritesOnly}
					favouritesOnly={favouritesOnly}
					newIds={newIds}
					onInspect={onInspect}
					siteMatches={perks.length > 0}
					state={shownState}
				/>
			)}
			{favouritesOnly || perksOnly || !data ? null : (
				<InfiniteEnd
					count={data.items.length}
					nextHref={`${pathname}?${shopFiltersQuery(
						{ category, order, page: lastPage + 1, search },
						null,
						kind,
						chosen
					)}`}
					query={list}
					skeletonClassName="h-48 rounded-xl"
				/>
			)}
			{siteLooks ? <PerkShelf items={perks} onOpen={onLook} /> : null}
		</BrowseSection>
	);
}
