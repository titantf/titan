"use client";

import type { SupplyOffer, SupplyPage } from "@hype/contracts/supply";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Skeleton } from "@hype/ui/components/skeleton";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsScroller,
	TabsTrigger,
} from "@hype/ui/components/tabs";
import { useQueryClient } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { OWNED_KEY } from "@/components/commerce/hooks";
import { docsUrl } from "@/components/core/docs-link";
import { offerOf } from "@/components/items/share/shared-item";
import { RowCount } from "@/components/site/nav-row";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryError } from "@/components/site/query-state";
import { SUPPLY_PAGES, type SupplyTab } from "@/config/supply-pages";
import { useSectionVisit } from "@/hooks/use-news";
import { usePageTitle } from "@/hooks/use-page-title";

import { BuyDialog } from "./buy-dialog";
import { DailyShelves } from "./daily-shelves";
import { splitDaily } from "./daily-split";
import { useSupplyPage } from "./hooks";
import { MyOrders } from "./my-orders";
import { OfferGrid } from "./offer-grid";
import { SectionTitle } from "./section-title";
import { ExpPacksShelf, GiftsShelf, Shelf } from "./standing-shelves";
import { supplyPageAt, supplyTabAt, supplyTabs } from "./supply-tabs";
import { WaitingStrip } from "./waiting-strip";

const DOCS = docsUrl("economy/supply-store") as Route;

/** Limited by stock or by time, or only sold here: the Exclusives shelf. */
const isExclusive = (offer: SupplyOffer) =>
	offer.exclusive || offer.stock !== null || offer.endsAt !== null;

function Intro() {
	return (
		<>
			Limited goods sold by Titan itself. You pay when you order, and the crate
			arrives in your inventory at its delivery time.{" "}
			<Link
				className="font-medium text-brand-text underline-offset-2 hover:underline"
				href={DOCS}
			>
				How the Supply Store works
			</Link>
		</>
	);
}

interface ShelfProps {
	/** Offers that came since the player's last visit (#1559). */
	newIds: ReadonlySet<string>;
	offers: SupplyOffer[];
	onExpire: () => void;
	onOrder: (offer: SupplyOffer) => void;
	page: SupplyPage;
}

/** The Exclusives tab. */
function Exclusives({ newIds, page, offers, onOrder, onExpire }: ShelfProps) {
	return (
		<section aria-labelledby="supply-exclusives" className="space-y-4">
			<SectionTitle
				id="supply-exclusives"
				lead="Limited by stock or by time. Sold out and ended drops stay here for a day."
				title="Exclusives"
			/>
			{offers.length > 0 ? (
				<OfferGrid
					newIds={newIds}
					offers={offers}
					onExpire={onExpire}
					onOrder={onOrder}
					priority
					serverNow={page.now}
				/>
			) : (
				<Empty className="bg-card">
					<EmptyHeader>
						<EmptyTitle>No exclusive drops right now</EmptyTitle>
						<EmptyDescription>
							The next one shows up here a week before it opens.
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			)}
		</section>
	);
}

/** The Always in stock tab: supply goods, EXP packs and gifts. */
function Standing({ newIds, page, offers, onOrder, onExpire }: ShelfProps) {
	return (
		<section aria-labelledby="supply-standing" className="space-y-6">
			<SectionTitle
				id="supply-standing"
				lead="No stock count and no end date."
				title="Always in stock"
			/>
			{offers.length > 0 ? (
				<Shelf
					description="Standing orders from the Titan depot."
					title="Supply goods"
				>
					<OfferGrid
						compact
						newIds={newIds}
						offers={offers}
						onExpire={onExpire}
						onOrder={onOrder}
						serverNow={page.now}
					/>
				</Shelf>
			) : null}
			<ExpPacksShelf />
			<GiftsShelf />
		</section>
	);
}

/** The My orders tab, for a signed-in player. */
function Orders() {
	return (
		<section aria-labelledby="supply-orders" className="space-y-4">
			<SectionTitle
				id="supply-orders"
				lead="What you ordered here. A waiting order can be cancelled for a full refund until it arrives."
				title="My orders"
			/>
			<MyOrders
				empty={
					<Empty className="bg-card">
						<EmptyHeader>
							<EmptyTitle>You have not ordered anything yet</EmptyTitle>
							<EmptyDescription>
								Pick a crate on another tab and it is tracked here until it
								arrives.
							</EmptyDescription>
						</EmptyHeader>
					</Empty>
				}
				preview
			/>
		</section>
	);
}

/**
 * The store's parts, one tab each with an address of its own
 * (config/supply-pages.ts). They switch in place: the pages all show this view.
 */
function SupplyTabs({
	page,
	signedIn,
	onOrder,
	onExpire,
}: {
	page: SupplyPage;
	signedIn: boolean;
	onOrder: (offer: SupplyOffer) => void;
	onExpire: () => void;
}) {
	const split = splitDaily(page);
	const tabs = supplyTabs({
		daily: split.drop !== null,
		signedIn,
	});
	const pathname = usePathname();
	const tab = supplyTabAt(pathname, tabs);
	usePageTitle(SUPPLY_PAGES[supplyPageAt(pathname)].title);
	const waiting = page.waiting?.count ?? 0;
	const newIds = useSectionVisit("supply");
	const shelf = { newIds, onExpire, onOrder, page };
	const exclusives = split.rest.filter(isExclusive);
	const standing = split.rest.filter((o) => !isExclusive(o));
	const inTab: Partial<Record<SupplyTab, SupplyOffer[]>> = {
		daily: split.drop?.current,
		exclusives,
		stock: standing,
	};
	// The tabs that hold something new say how much; the open one shows it.
	const newIn = (name: SupplyTab) =>
		name === tab
			? 0
			: (inTab[name] ?? []).filter((o) => newIds.has(o.id)).length;
	return (
		<Tabs
			className="gap-6"
			onValueChange={(next) => {
				const { path } = SUPPLY_PAGES[next as SupplyTab];
				window.history.pushState(null, "", `${path}${window.location.search}`);
			}}
			value={tab}
		>
			<TabsScroller className="page-bleed max-w-none md:[--page-gutter:1.5rem]">
				<TabsList
					aria-label="Supply Store"
					className="group-data-horizontal/tabs:h-10"
				>
					{tabs.map((name) => (
						<TabsTrigger className="px-3" key={name} value={name}>
							{SUPPLY_PAGES[name].label}
							<RowCount count={newIn(name)} />
							{name === "orders" && waiting > 0 ? (
								<span className="text-muted-foreground tabular-nums">
									{waiting}
								</span>
							) : null}
						</TabsTrigger>
					))}
				</TabsList>
			</TabsScroller>
			<TabsContent className="space-y-10" value="daily">
				<DailyShelves {...shelf} split={split} />
			</TabsContent>
			<TabsContent value="exclusives">
				<Exclusives {...shelf} offers={exclusives} />
			</TabsContent>
			<TabsContent value="stock">
				<Standing {...shelf} offers={standing} />
			</TabsContent>
			{signedIn ? (
				<TabsContent value="orders">
					<Orders />
				</TabsContent>
			) : null}
		</Tabs>
	);
}

/** An order that arrived is in the inventory: read "You own 3" again. */
function useOwnedAfterArrival(waiting: number) {
	const queryClient = useQueryClient();
	const before = useRef(waiting);
	useEffect(() => {
		if (waiting < before.current) {
			queryClient.invalidateQueries({ queryKey: OWNED_KEY });
		}
		before.current = waiting;
	}, [waiting, queryClient]);
}

/** /supply and its tabs: Titan's own store of limited goods that arrive by delivery. */
export function SupplyView({
	initial,
	item = null,
}: {
	initial?: SupplyPage;
	/** The item a shared link opens (`?item=`, #1429). */
	item?: string | null;
}) {
	const { data: page, error, refetch } = useSupplyPage(initial);
	// From the server's answer, so the first render matches on both sides.
	const signedIn = Boolean(page?.waiting);
	useOwnedAfterArrival(page?.waiting?.count ?? 0);
	const [selectedId, setSelectedId] = useState<string | null>(
		() => offerOf(initial?.offers, item)?.id ?? null
	);
	const reload = () => {
		refetch();
	};
	// Always the offer as the server last described it (price, stock, state).
	const selected = page?.offers.find((o) => o.id === selectedId) ?? null;
	const order = (offer: SupplyOffer) => setSelectedId(offer.id);
	return (
		<PageContainer className="space-y-8">
			<div className="space-y-4">
				<PageHeader
					className="pb-0"
					description={<Intro />}
					title="Supply Store"
				/>
				{page ? (
					<WaitingStrip onArrive={reload} page={page} signedIn={signedIn} />
				) : null}
			</div>

			{error && !page ? (
				<QueryError
					error={error}
					onRetry={reload}
					title="Couldn't load the Supply Store"
				/>
			) : null}
			{page || error ? null : (
				<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
					<Skeleton className="h-96 rounded-xl" />
					<Skeleton className="h-96 rounded-xl" />
					<Skeleton className="hidden h-96 rounded-xl lg:block" />
				</div>
			)}

			{page ? (
				<>
					<SupplyTabs
						onExpire={reload}
						onOrder={order}
						page={page}
						signedIn={signedIn}
					/>
					<BuyDialog
						offer={selected}
						onClose={() => setSelectedId(null)}
						serverNow={page.now}
					/>
				</>
			) : null}
		</PageContainer>
	);
}
