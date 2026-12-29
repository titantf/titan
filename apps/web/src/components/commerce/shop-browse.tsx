"use client";

import { kindsOfType } from "@hype/contracts/item-type-filter";
import { POSE_FILTERS, POSE_KIND } from "@hype/contracts/poses";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import type { ComponentProps, ReactNode } from "react";

import { ListBar, ListLine } from "@/components/items/picker/list-bar";
import { sortList } from "@/components/items/picker/list-sort";
import { InfiniteEnd } from "@/components/site/infinite-list";
import { PinnedBar } from "@/components/site/pinned-bar";
import { RememberedReset } from "@/components/site/remembered-list";
import { SectionTitle } from "@/components/supply/section-title";
import { FullListLink } from "@/components/wardrobe/full-list-link";
import { WholeListLink } from "@/components/wishlist/whole-list-link";
import { useMe } from "@/hooks/use-me";

import { useShopFavourites } from "./favourites";
import { ShopChips, shopSummary } from "./shop-chips";
import { ShopEmpty } from "./shop-empty";
import {
	DEFAULT_SHOP_FILTERS,
	kindOfCategory,
	PLUS_KIND,
	SHOP_ORDERS,
	SITE_LOOK_CATEGORY,
	shopFiltersOn,
	shopFiltersQuery,
} from "./shop-filters";
import { ShopGrid } from "./shop-grid";
import { type ShopGridView, shownPerks, useShopList } from "./shop-list-hooks";
import {
	chipOfKind,
	POSE_CHIPS,
	pickSiteShopGroup,
	SITE_SHOP_ITEMS,
} from "./site-shop";
import type { Paged, ShopItem } from "./types";

const SORTS = sortList(SHOP_ORDERS);

/** The kinds the shop shows a short pick of: the Loadout has the full list. */
const PICKED_KINDS = new Set<string | null>([...POSE_FILTERS, "unusual"]);

// The kind chips of Site Look and Consumable, and the Titan+ perks listed with
// Site Look: chunks of their own, loaded there or by a search that finds a perk.
const SiteKindChips = dynamic(
	() => import("./site-shop-shelf").then((m) => m.SiteKindChips),
	// A boundary of its own: the page stays while this loads (#2081).
	{ loading: () => null }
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

/** The kind chips of a category (#933, #1829); none while favourites are shown. */
function kindChips(
	category: string,
	kind: string | null,
	favouritesOnly: boolean
): Pick<ReturnType<typeof pickSiteShopGroup>, "group" | "groups"> {
	if (favouritesOnly) {
		return { group: null, groups: [] };
	}
	return category === SITE_LOOK_CATEGORY
		? pickSiteShopGroup(SITE_SHOP_ITEMS, chipOfKind(kind))
		: {
				group: kind,
				groups: kindsOfType(category).map(({ id, plural }) => ({
					id,
					label: plural,
				})),
			};
}

/** Still or Moving, under the Poses chip (#1968). */
function PoseChips({
	group,
	kind,
	onChange,
}: {
	group: string | null;
	kind: string | null;
	onChange: (patch: Partial<ShopGridView>) => void;
}) {
	return group === POSE_KIND ? (
		<SiteKindChips
			group={kind === POSE_KIND ? null : kind}
			groups={POSE_CHIPS}
			label="Still or moving"
			onGroup={(next) => onChange({ kind: next ?? POSE_KIND, page: 1 })}
		/>
	) : null;
}

/** The whole catalogue: the category chips, the sort and the grid. */
export function ShopBrowse({
	view,
	initialData,
	newIds,
	titled,
	onChange,
	onEverything,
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
	/** Shows the whole catalogue: no search, no type, no favourites. */
	onEverything: () => void;
	onInspect: (itemId: string) => void;
	onLook: (look: string) => void;
}) {
	const { category, chosen, kind, order, page, search } = view;
	const { data: me } = useMe();
	const pathname = usePathname();
	// Remembered for a player who is signed out now: they have none to show.
	const favouritesOnly = view.favourites && me !== null;
	const favourites = useShopFavourites();

	const siteLooks = category === SITE_LOOK_CATEGORY && !favouritesOnly;
	const shownKind = kindOfCategory(category, kind);
	const { group, groups } = kindChips(category, shownKind, favouritesOnly);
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
		favouriteCount: favourites.data?.items.length ?? null,
		favouritesOnly,
		onCategory: (c: string) => {
			onChange({
				category: c,
				chosen: true,
				favourites: false,
				kind: null,
				page: 1,
			});
		},
		onFavourites: () => onChange({ favourites: !favouritesOnly }),
		signedIn: Boolean(me),
	};

	return (
		<BrowseSection titled={titled}>
			<PinnedBar>
				<div className="-m-1 mb-1 hidden max-h-[40dvh] overflow-y-auto p-1 md:block">
					<ShopChips {...chipProps} />
				</div>
				<ListBar
					extra={(inDrawer) =>
						inDrawer ? <ShopChips {...chipProps} wrap /> : null
					}
					extraOn={shopFiltersOn(category, favouritesOnly)}
					filters={[]}
					onClear={() => {
						onChange({
							category: DEFAULT_SHOP_FILTERS.category,
							chosen: false,
							favourites: false,
							kind: null,
							page: 1,
						});
					}}
					sort={
						perksOnly
							? undefined
							: {
									...SORTS,
									onChange: (next) => onChange({ order: next, page: 1 }),
									value: order,
								}
					}
				/>
			</PinnedBar>
			<ListLine
				action={<RememberedReset />}
				status={shopSummary({
					category,
					favouritesOnly,
					search,
					total: perksOnly ? perks.length : (data?.total ?? null),
				})}
			/>
			{groups.length > 1 ? (
				<SiteKindChips
					group={group}
					groups={groups}
					onGroup={(next) => onChange({ kind: next, page: 1 })}
				/>
			) : null}
			<PoseChips group={group} kind={shownKind} onChange={onChange} />
			{favouritesOnly ? <WholeListLink /> : null}
			{siteLooks && PICKED_KINDS.has(shownKind) ? <FullListLink /> : null}
			{siteLooks ? null : <PerkShelf items={perks} onOpen={onLook} />}
			{perksOnly ? null : (
				<ShopGrid
					below={titled}
					empty={
						<ShopEmpty
							category={category}
							favouritesOnly={favouritesOnly}
							onEverything={onEverything}
							search={search}
							siteMatches={perks.length > 0}
						/>
					}
					faded={list.isPlaceholderData && !favouritesOnly}
					newIds={newIds}
					onInspect={onInspect}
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
