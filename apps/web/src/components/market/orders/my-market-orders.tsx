"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { compactNumber } from "@hype/contracts/number-format";
import type { NewsSection } from "@hype/contracts/whats-new";
import { buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits, Num } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import { BlockError } from "@/components/market/item-market/block-state";
import type {
	BuyOrder,
	MyOrdersSummary,
	MySale,
} from "@/components/market/item-market/types";
import type { MarketItem } from "@/components/market/types";
import { LoadMore, useCursorList } from "@/components/market/use-cursor-list";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { NewMark } from "@/components/site/new-mark";
import { RelativeTime } from "@/components/site/relative-time";
import { SectionCount } from "@/components/site/section-count";
import { newFirst, useSectionVisit } from "@/hooks/use-news";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { api } from "@/lib/api-client";
import { formatCredits, formatNumber } from "@/lib/format";

import { ORDER_VIEW_LIST, ORDER_VIEWS, type OrdersView } from "./views";

const KEY = [...MARKET_KEY, "my-orders"] as const;

const STATUS_WORDS: Record<BuyOrder["status"], string> = {
	cancelled: "Cancelled",
	expired: "Expired",
	filled: "Filled",
	open: "Open",
};

/** The lists that count what is new, and the counter each one clears. */
const NEWS_OF: Partial<Record<OrdersView, NewsSection>> = {
	bought: "bought",
	closed: "orders",
	sold: "sold",
};

/** How many orders are open, and what the held credits wait for. */
const heldWords = (data: MyOrdersSummary, t: Translate): string =>
	data.open === 1
		? t(
				"1 open order of {limit} allowed. These credits are out of your balance until an order fills, you cancel it or it expires.",
				{ limit: formatNumber(data.limit) }
			)
		: t(
				"{count} open orders of {limit} allowed. These credits are out of your balance until an order fills, you cancel it or it expires.",
				{ count: compactNumber(data.open), limit: formatNumber(data.limit) }
			);

/** The one strong figure of the page: what the open orders hold right now. */
function HeldBand() {
	const t = useT();
	const summary = useQuery({
		queryFn: () => api.get<MyOrdersSummary>("/api/market/orders/summary"),
		queryKey: [...KEY, "summary"],
	});
	if (summary.error && !summary.data) {
		return (
			<BlockError
				error={summary.error}
				onRetry={() => summary.refetch()}
				title={t("Couldn't load your held credits")}
			/>
		);
	}
	const { data } = summary;
	return (
		<section
			aria-label={t("Credits held by your buy orders")}
			className="rounded-2xl bg-brand/15 px-4 py-4 sm:px-6"
		>
			<p className="text-muted-foreground text-xs">
				{t("Held by open buy orders")}
			</p>
			{data ? (
				<>
					<p className="flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none sm:text-5xl">
						<Coin3D size={40} />
						<Credits bare cents={data.held} />
					</p>
					<p className="mt-1.5 text-muted-foreground text-sm">
						{data.open === 0
							? t(
									"Nothing is held. Place a buy order on an item page to wait for your price."
								)
							: heldWords(data, t)}
					</p>
				</>
			) : (
				// The height of the figure and its note, so the lists below stay
				// where they are (#1424).
				<>
					<Skeleton className="h-10 w-40 sm:h-12" />
					<Skeleton className="mt-1.5 h-10 w-full sm:h-5 sm:max-w-md" />
				</>
			)}
		</section>
	);
}

function ItemCell({
	item,
	note,
}: {
	item: MarketItem | null;
	note: ReactNode;
}) {
	const t = useT();
	const name = item
		? `${item.quality} ${plainText(item.name)}`
		: t("Unknown item");
	return (
		<div className="flex min-w-0 flex-1 items-center gap-3">
			<ItemTile item={item} size={44} />
			<div className="min-w-0">
				{item ? (
					<Link
						className="block truncate font-medium text-sm hover:underline"
						href={`/market/${item.id}` as Route}
						prefetch={false}
					>
						{name}
					</Link>
				) : (
					<p className="truncate font-medium text-sm">{name}</p>
				)}
				<p className="text-muted-foreground text-xs">{note}</p>
			</div>
		</div>
	);
}

const ROW =
	"flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-3 py-2.5";

function Rows({
	query,
	isEmpty,
	empty,
	errorTitle,
	noun,
	children,
}: {
	query: {
		error: unknown;
		fetchNextPage: () => unknown;
		hasNextPage: boolean;
		isFetchingNextPage: boolean;
		isPending: boolean;
		refetch: () => unknown;
	};
	isEmpty: boolean;
	empty: ReactNode;
	errorTitle: string;
	/** What the rows are: "Couldn't load more {noun}". */
	noun: string;
	children: ReactNode;
}) {
	if (query.isPending) {
		return (
			<div aria-busy="true" className="space-y-2 p-2">
				{["a", "b", "c"].map((key) => (
					<Skeleton className="h-14 rounded-xl" key={key} />
				))}
			</div>
		);
	}
	if (query.error && isEmpty) {
		return (
			<BlockError
				error={query.error}
				onRetry={() => query.refetch()}
				title={errorTitle}
			/>
		);
	}
	if (isEmpty) {
		return (
			<p className="px-4 py-10 text-center text-muted-foreground text-sm">
				{empty}
			</p>
		);
	}
	return (
		<>
			<ul className="space-y-1 p-2 [&>li:nth-child(even)]:bg-muted/60">
				{children}
			</ul>
			<div className="px-2 pb-2 empty:hidden">
				<LoadMore noun={noun} query={query} />
			</div>
		</>
	);
}

function OrderRows({ box }: { box: "open" | "closed" }) {
	const t = useT();
	const { items, query } = useCursorList<BuyOrder>({
		params: { box },
		path: "/api/market/orders/mine",
		queryKey: [...KEY, box],
	});
	const newIds = useSectionVisit(NEWS_OF[box] ?? null);
	const cancel = useMarketAction(
		(id: string, attempt) =>
			api.post<BuyOrder>(`/api/market/orders/${id}/cancel`, undefined, attempt),
		{
			credits: true,
			success: (order) =>
				t("Buy order cancelled. {price} is back in your balance.", {
					price: formatCredits(order.refunded, { unit: true }),
				}),
		}
	);
	return (
		<Rows
			empty={
				box === "open"
					? t(
							"No open buy orders. Open an item on the Market and place one to buy at your price."
						)
					: t(
							"No closed buy orders yet. Filled, cancelled and expired orders are kept here."
						)
			}
			errorTitle={t("Couldn't load your buy orders")}
			isEmpty={items.length === 0}
			noun="orders"
			query={query}
		>
			{newFirst(items, (order) => newIds.has(order.id)).map((order) => (
				<li className={ROW} key={order.id}>
					<ItemCell
						item={order.item}
						note={
							order.status === "open" ? (
								<RelativeTime
									date={order.expiresAt}
									prefix="Expires"
									withTitle
								/>
							) : (
								<>
									{t(STATUS_WORDS[order.status])}{" "}
									<RelativeTime
										date={order.closedAt ?? order.createdAt}
										withTitle
									/>
									{newIds.has(order.id) ? <NewMark className="ml-1.5" /> : null}
								</>
							)
						}
					/>
					<dl className="flex gap-4 text-right text-sm tabular-nums">
						<div>
							<dt className="text-muted-foreground text-xs">
								{t("Price each")}
							</dt>
							<dd className="inline-flex items-center gap-1 font-semibold">
								<Credits cents={order.price} />
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">{t("Bought")}</dt>
							<dd>
								<Num value={order.filled} /> of <Num value={order.quantity} />
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">
								{order.status === "open" ? t("Held") : t("Given back")}
							</dt>
							<dd className="inline-flex items-center gap-1 font-semibold">
								<Credits
									cents={order.status === "open" ? order.held : order.refunded}
								/>
							</dd>
						</div>
					</dl>
					{order.status === "open" ? (
						<ConfirmButton
							busy={cancel.isPending}
							confirmLabel={t("Cancel order")}
							description={
								<>
									<CurrencyAmount amount={order.held} currency="credits" /> held
									by this order returns to your balance.
								</>
							}
							destructive
							onConfirm={() => cancel.mutate(order.id)}
							title={t("Cancel this buy order?")}
						>
							{t("Cancel")}
						</ConfirmButton>
					) : null}
				</li>
			))}
		</Rows>
	);
}

/**
 * What a sale moved: the credits, after the fee for the seller. An item trade
 * says so, with the credits that came on top of the items (#4276).
 */
function SaleMoney({ sale, side }: { sale: MySale; side: "bought" | "sold" }) {
	const t = useT();
	const credits = sale.forItems ? sale.extraCredits : sale.price;
	return (
		<span className="inline-flex items-center gap-1">
			{sale.forItems ? t("Items") : null}
			{sale.forItems && credits > 0 ? "+" : null}
			{sale.forItems && credits <= 0 ? null : (
				<Credits cents={side === "sold" ? credits - sale.fee : credits} />
			)}
		</span>
	);
}

function SaleRows({ side }: { side: "bought" | "sold" }) {
	const t = useT();
	const { items, query } = useCursorList<MySale>({
		params: { side },
		path: "/api/market/sales/mine",
		queryKey: [...KEY, "sales", side],
	});
	const newIds = useSectionVisit(side);
	return (
		<Rows
			empty={
				side === "bought"
					? t("You have not bought anything on the Market yet.")
					: t(
							"You have not sold anything on the Market yet. List an item from your inventory to start."
						)
			}
			errorTitle={
				side === "bought"
					? t("Couldn't load your purchases")
					: t("Couldn't load your sales")
			}
			isEmpty={items.length === 0}
			noun={side === "bought" ? "purchases" : "sales"}
			query={query}
		>
			{newFirst(items, (sale) => newIds.has(sale.id)).map((sale) => {
				let how = t("Listing");
				if (sale.forItems) {
					how = t("Traded for items");
				} else if (sale.viaAuction) {
					how = t("Auction");
				} else if (sale.viaBuyOrder) {
					how = t("Buy order");
				}
				return (
					<li className={ROW} key={sale.id}>
						<ItemCell
							item={sale.item}
							note={
								<>
									{how}, <RelativeTime date={sale.soldAt} withTitle />
									{newIds.has(sale.id) ? <NewMark className="ml-1.5" /> : null}
								</>
							}
						/>
						<p className="text-right text-sm tabular-nums">
							<span className="block text-muted-foreground text-xs">
								{side === "bought" ? t("You paid") : t("You got")}
							</span>
							<span className="font-semibold">
								<SaleMoney sale={sale} side={side} />
							</span>
						</p>
					</li>
				);
			})}
		</Rows>
	);
}

/** Above every list of `/market/orders`: held credits and the lists' buttons. */
export function MyOrdersHead() {
	const t = useT();
	const pathname = usePathname();
	return (
		<>
			<HeldBand />
			{/* One line that scrolls sideways on a phone: a counter that comes or
			    goes must not wrap it and move the list (#1424). */}
			<nav
				aria-label={t("Lists")}
				className="max-sm:page-bleed flex gap-2 max-sm:overflow-x-auto max-sm:py-1 sm:flex-wrap max-sm:[scrollbar-width:none]"
			>
				{ORDER_VIEW_LIST.map((view) => {
					const { label, path } = ORDER_VIEWS[view];
					const here = pathname === path;
					const section = NEWS_OF[view];
					return (
						<Link
							aria-current={here ? "page" : undefined}
							className={cn(
								buttonVariants({
									size: "sm",
									variant: here ? "default" : "outline",
								})
							)}
							href={path}
							key={view}
							scroll={false}
						>
							{t(label)}
							{section ? <SectionCount sections={[section]} /> : null}
						</Link>
					);
				})}
			</nav>
		</>
	);
}

/** One list: buy orders by state, purchases or sales. */
export function MyOrdersList({ view }: { view: OrdersView }) {
	const t = useT();
	return (
		<section
			aria-label={t(ORDER_VIEWS[view].label)}
			className="overflow-hidden rounded-2xl bg-card"
		>
			{view === "open" || view === "closed" ? (
				<OrderRows box={view} />
			) : (
				<SaleRows side={view} />
			)}
		</section>
	);
}
