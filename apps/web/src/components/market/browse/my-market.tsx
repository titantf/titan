"use client";

import { shownCopyName } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { RelativeTime } from "@/components/site/relative-time";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { countLabel, formatNumber } from "@/lib/format";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { AddShelves } from "../auctions/shelf-parts";
import { shelfLabel } from "../auctions/shelves";
import { Panel } from "../item-market/panel";
import { ListingRow, type ListingViewer } from "../listing-row";
import { ORDER_VIEWS } from "../orders/views";
import type { Listing, MarketItem, RemoveListingResult } from "../types";
import { LoadMore, useCursorList } from "../use-cursor-list";
import { MARKET_KEY, useMarketAction } from "../use-market-action";
import { useShelves } from "../use-shelves";
import {
	fetchBrowse,
	fetchMyOpenOrders,
	fetchMyOrdersSummary,
	MARKET_PATHS,
	type MySale,
	ORDERS_HREF,
} from "./market-api";
import { errorText, MarketNotice } from "./market-notice";

const KEY = [...MARKET_KEY, "my-market"] as const;
/** Rows of the two short lists; the full lists are on the orders page. */
const PREVIEW = 5;

function Rows({ count = 3 }: { count?: number }) {
	return (
		<div aria-busy="true" className="space-y-2 px-4 py-2">
			{Array.from({ length: count }, (_, n) => `row-${n}`).map((key) => (
				<Skeleton className="h-12 rounded-xl" key={key} />
			))}
		</div>
	);
}

function PanelError({
	title,
	error,
	onRetry,
}: {
	title: string;
	error: unknown;
	onRetry: () => void;
}) {
	const t = useT();
	return (
		<div
			className="mx-2 flex flex-col items-center gap-2 rounded-xl bg-tint px-4 py-6 text-center"
			role="alert"
		>
			<p className="font-medium text-sm">{title}</p>
			<p className="text-muted-foreground text-xs">{errorText(error, t)}</p>
			<Button onClick={onRetry} size="sm" variant="outline">
				{t("Try again")}
			</Button>
		</div>
	);
}

const Quiet = ({ children }: { children: ReactNode }) => (
	<p className="px-4 py-6 text-center text-muted-foreground text-sm">
		{children}
	</p>
);

function ItemLine({
	item,
	note,
	value,
}: {
	item: MarketItem | null;
	note: ReactNode;
	value: ReactNode;
}) {
	const t = useT();
	const href = (item ? `/market/${item.id}` : "/market") as Route;
	return (
		<li className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-tint">
			<Link
				className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href={href}
				prefetch={false}
			>
				<ItemTile
					beside="name and quality"
					item={item}
					size={40}
					tooltip={false}
				/>
				<span className="min-w-0">
					<span className="block truncate font-medium text-sm">
						{item ? (
							<ColouredText text={shownCopyName(item)} />
						) : (
							t("Unknown item")
						)}
					</span>
					{item ? <QualityTag quality={item.quality} /> : null}
				</span>
			</Link>
			<div className="shrink-0 text-right">
				<p className="font-semibold text-sm tabular-nums">{value}</p>
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
		</li>
	);
}

/**
 * The viewer's active listings, each with its price against the lowest, and
 * the shelves of their stall they use (with the way to add shelves).
 */
function MyListings({
	viewer,
	onSell,
}: {
	viewer: ListingViewer;
	onSell: () => void;
}) {
	const t = useT();
	const { items, pending, query } = useCursorList<Listing>({
		path: MARKET_PATHS.myListings,
		queryKey: [...MARKET_KEY, "mine"],
	});
	const ids = [...new Set(items.flatMap((l) => (l.item ? [l.item.id] : [])))]
		.sort()
		.slice(0, 60);
	// The lowest price of each listed item, from the list's own route.
	const lowest = useQuery({
		enabled: ids.length > 0,
		queryFn: () => fetchBrowse({ items: ids.join(","), limit: 60 }),
		queryKey: [...KEY, "lowest", ids],
	});
	const lowestOf = new Map(
		(lowest.data?.items ?? []).map((g) => [g.item.id, g.minPrice])
	);
	const remove = useMarketAction(
		(id: string, attempt) =>
			api.delete<RemoveListingResult>(
				`/api/market/listings/${id}`,
				undefined,
				attempt
			),
		{
			success: (d) =>
				t("{label} is back in your inventory.", { label: d.label }),
		}
	);
	const shelves = useShelves();
	const count = `${formatNumber(items.length)}${query.hasNextPage ? "+" : ""}`;
	// "3 of 5 shelves used" once the stall loads, the plain count until then.
	let aside: string | undefined;
	if (shelves.usage) {
		aside = shelfLabel(shelves.usage);
	} else if (items.length > 0) {
		aside = t("{count} active", { count });
	}
	return (
		<Panel
			action={
				<span className="flex flex-wrap items-center gap-2">
					{shelves.usage && shelves.expander ? (
						<AddShelves {...shelves.expander} usage={shelves.usage} />
					) : null}
					<Button onClick={onSell} size="sm">
						{t("Sell an item")}
					</Button>
				</span>
			}
			aside={aside}
			id="my-listings"
			title={t("My listings")}
		>
			{pending ? <Rows /> : null}
			{query.error && items.length === 0 ? (
				<PanelError
					error={query.error}
					onRetry={() => query.refetch()}
					title={t("Couldn't load your listings")}
				/>
			) : null}
			{!(pending || query.error) && items.length === 0 ? (
				<Quiet>
					{t(
						"You have nothing listed. An item you list leaves your inventory until it sells or you remove the listing."
					)}
				</Quiet>
			) : null}
			{items.length > 0 ? (
				<ul className="px-2">
					{items.map((listing) => (
						<ListingRow
							hideSeller
							key={listing.id}
							listing={listing}
							lowest={listing.item ? lowestOf.get(listing.item.id) : null}
							onRemove={(l) => remove.mutate(l.id)}
							pending={remove.isPending}
							showItem
							viewer={viewer}
						/>
					))}
				</ul>
			) : null}
			<div className="px-2 pt-2 empty:hidden">
				<LoadMore noun="listings" query={query} />
			</div>
		</Panel>
	);
}

/** What the open buy orders hold, the newest few, and the way to all of them. */
function MyOrders() {
	const t = useT();
	const summary = useQuery({
		queryFn: fetchMyOrdersSummary,
		queryKey: [...KEY, "orders-summary"],
	});
	const orders = useQuery({
		queryFn: () => fetchMyOpenOrders(PREVIEW),
		queryKey: [...KEY, "orders"],
	});
	const rows = orders.data?.items ?? [];
	const held = summary.data;
	return (
		<Panel
			action={
				<Button
					nativeButton={false}
					render={<Link href={ORDERS_HREF as Route} prefetch={false} />}
					size="sm"
					variant="outline"
				>
					{t("Manage buy orders")}
				</Button>
			}
			aside={
				held ? (
					<>
						{countLabel(held.open, "open order")}, <Credits cents={held.held} />{" "}
						held
					</>
				) : undefined
			}
			id="my-orders"
			title={t("My buy orders")}
		>
			{orders.isPending ? <Rows /> : null}
			{orders.error && !orders.data ? (
				<PanelError
					error={orders.error}
					onRetry={() => orders.refetch()}
					title={t("Couldn't load your buy orders")}
				/>
			) : null}
			{orders.data && rows.length === 0 ? (
				<Quiet>
					{t(
						"No open buy order. On an item's page you can name your price and wait: the credits are held until a seller takes it, you cancel, or it expires."
					)}
				</Quiet>
			) : null}
			{rows.length > 0 ? (
				<ul className="px-2">
					{rows.map((order) => (
						<ItemLine
							item={order.item}
							key={order.id}
							note={
								<>
									{countLabel(order.remaining, "still wanted", "still wanted")},{" "}
									<RelativeTime date={order.expiresAt} prefix="expires" />
								</>
							}
							value={
								<span className="inline-flex items-center gap-1">
									<Credits cents={order.price} /> each
								</span>
							}
						/>
					))}
				</ul>
			) : null}
		</Panel>
	);
}

/** The viewer's newest sales. Purchases and the full history are on the orders page. */
function MySales() {
	const t = useT();
	const sales = useQuery({
		queryFn: () =>
			api.get<{ items: MySale[] }>(MARKET_PATHS.mySales, {
				limit: PREVIEW,
				side: "sold",
			}),
		queryKey: [...KEY, "sales"],
	});
	const rows = sales.data?.items ?? [];
	return (
		<Panel
			action={
				<Button
					nativeButton={false}
					render={<Link href={ORDER_VIEWS.sold.path} prefetch={false} />}
					size="sm"
					variant="outline"
				>
					{t("All sales and purchases")}
				</Button>
			}
			aside={
				rows.length > 0 ? t("Last {count}", { count: rows.length }) : undefined
			}
			id="my-sales"
			title={t("My sales")}
		>
			{sales.isPending ? <Rows /> : null}
			{sales.error && !sales.data ? (
				<PanelError
					error={sales.error}
					onRetry={() => sales.refetch()}
					title={t("Couldn't load your sales")}
				/>
			) : null}
			{sales.data && rows.length === 0 ? (
				<Quiet>{t("Nothing sold yet. Your first sale shows up here.")}</Quiet>
			) : null}
			{rows.length > 0 ? (
				<ul className="px-2">
					{rows.map((sale) => (
						<ItemLine
							item={sale.item}
							key={sale.id}
							note={
								<>
									{sale.viaAuction ? "At auction, " : ""}
									{sale.viaBuyOrder ? "To a buy order, " : ""}
									<RelativeTime date={sale.soldAt} />
								</>
							}
							value={saleValue(sale, t)}
						/>
					))}
				</ul>
			) : null}
		</Panel>
	);
}

/**
 * What a sale brought: credits, or "For items" for an item trade, with the
 * credits that came on top of them (#4276).
 */
function saleValue(sale: MySale, t: Translate): ReactNode {
	if (sale.forItems || sale.price <= 0) {
		return sale.extraCredits > 0 ? (
			<span className="inline-flex items-center gap-1">
				{t("For items")} +
				<Credits cents={sale.extraCredits - sale.fee} />
			</span>
		) : (
			t("For items")
		);
	}
	return (
		<span className="inline-flex items-center gap-1">
			<Credits cents={sale.price - sale.fee} />
		</span>
	);
}

/**
 * "My market": the viewer's listings, buy orders and sales on one screen.
 * Removing a listing calls the market's own route; orders and the full
 * history are managed on the orders page. Signed out it asks to sign in.
 */
export function MyMarket({
	viewer,
	onSell,
}: {
	viewer: ListingViewer | null;
	onSell: () => void;
}) {
	const t = useT();
	if (!viewer) {
		return (
			<MarketNotice
				action={
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/market/mine")} />}
					>
						{t("Sign in with Steam")}
					</Button>
				}
				title={t("Sign in to see your market")}
			>
				{t(
					"Your listings, your buy orders and what you sold are shown here once you are signed in. Browsing needs no account."
				)}
			</MarketNotice>
		);
	}
	return (
		<div className="space-y-3">
			<MyListings onSell={onSell} viewer={viewer} />
			<div className="grid gap-3 lg:grid-cols-2">
				<MyOrders />
				<MySales />
			</div>
		</div>
	);
}
