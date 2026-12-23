"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { buttonVariants } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { Coin3D } from "@/components/core/coin/coin-3d";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits, Num } from "@/components/core/num";
import { BlockError } from "@/components/market/item-market/block-state";
import type {
	BuyOrder,
	MyOrdersSummary,
	MySale,
} from "@/components/market/item-market/types";
import { ItemImage } from "@/components/market/item-tile";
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
import { api } from "@/lib/api-client";
import { countLabel, formatCredits, formatNumber } from "@/lib/format";

import { ORDER_VIEWS, type OrdersView } from "./views";

const KEY = [...MARKET_KEY, "my-orders"] as const;

const STATUS_WORDS: Record<BuyOrder["status"], string> = {
	cancelled: "Cancelled",
	expired: "Expired",
	filled: "Filled",
	open: "Open",
};

/** The one strong figure of the page: what the open orders hold right now. */
function HeldBand() {
	const summary = useQuery({
		queryFn: () => api.get<MyOrdersSummary>("/api/market/orders/summary"),
		queryKey: [...KEY, "summary"],
	});
	if (summary.error && !summary.data) {
		return (
			<BlockError
				error={summary.error}
				onRetry={() => summary.refetch()}
				what="your held credits"
			/>
		);
	}
	const { data } = summary;
	return (
		<section
			aria-label="Credits held by your buy orders"
			className="rounded-2xl bg-brand/15 px-4 py-4 sm:px-6"
		>
			<p className="text-muted-foreground text-xs">Held by open buy orders</p>
			{data ? (
				<>
					<p className="flex items-center gap-2 font-display font-extrabold text-4xl tabular-nums leading-none sm:text-5xl">
						<Coin3D size={40} />
						<Credits cents={data.held} />
					</p>
					<p className="mt-1.5 text-muted-foreground text-sm">
						{data.open === 0
							? "Nothing is held. Place a buy order on an item page to wait for your price."
							: `${countLabel(data.open, "open order")} of ${formatNumber(data.limit)} allowed. These credits are out of your balance until an order fills, you cancel it or it expires.`}
					</p>
				</>
			) : (
				<Skeleton className="mt-1 h-10 w-40" />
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
	const name = item
		? `${item.quality} ${plainText(item.name)}`
		: "Unknown item";
	return (
		<div className="flex min-w-0 flex-1 items-center gap-3">
			<ItemImage className="size-11 shrink-0" item={item} />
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
	what,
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
	what: string;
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
				what={what}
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
				<LoadMore query={query} />
			</div>
		</>
	);
}

function OrderRows({ box }: { box: "open" | "closed" }) {
	const { items, query } = useCursorList<BuyOrder>({
		params: { box },
		path: "/api/market/orders/mine",
		queryKey: [...KEY, box],
	});
	const cancel = useMarketAction(
		(id: string, attempt) =>
			api.post<BuyOrder>(`/api/market/orders/${id}/cancel`, undefined, attempt),
		{
			credits: true,
			success: (order) =>
				`Buy order cancelled. ${formatCredits(order.refunded)} is back in your balance.`,
		}
	);
	return (
		<Rows
			empty={
				box === "open"
					? "No open buy orders. Open an item on the Market and place one to buy at your price."
					: "No closed buy orders yet. Filled, cancelled and expired orders are kept here."
			}
			isEmpty={items.length === 0}
			query={query}
			what="your buy orders"
		>
			{items.map((order) => (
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
									{STATUS_WORDS[order.status]}{" "}
									<RelativeTime
										date={order.closedAt ?? order.createdAt}
										withTitle
									/>
								</>
							)
						}
					/>
					<dl className="flex gap-4 text-right text-sm tabular-nums">
						<div>
							<dt className="text-muted-foreground text-xs">Price each</dt>
							<dd className="inline-flex items-center gap-1 font-semibold">
								<CreditsIcon className="size-3.5" />
								<Credits cents={order.price} />
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">Bought</dt>
							<dd>
								<Num value={order.filled} /> of <Num value={order.quantity} />
							</dd>
						</div>
						<div>
							<dt className="text-muted-foreground text-xs">
								{order.status === "open" ? "Held" : "Given back"}
							</dt>
							<dd className="inline-flex items-center gap-1 font-semibold">
								<CreditsIcon className="size-3.5" />
								<Credits
									cents={order.status === "open" ? order.held : order.refunded}
								/>
							</dd>
						</div>
					</dl>
					{order.status === "open" ? (
						<ConfirmButton
							confirmLabel="Cancel order"
							description={
								<>
									<CurrencyAmount amount={order.held} currency="credits" /> held
									by this order returns to your balance.
								</>
							}
							destructive
							disabled={cancel.isPending}
							onConfirm={() => cancel.mutate(order.id)}
							title="Cancel this buy order?"
						>
							Cancel
						</ConfirmButton>
					) : null}
				</li>
			))}
		</Rows>
	);
}

function SaleRows({ side }: { side: "bought" | "sold" }) {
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
					? "You have not bought anything on the Market yet."
					: "You have not sold anything on the Market yet. List an item from your inventory to start."
			}
			isEmpty={items.length === 0}
			query={query}
			what={side === "bought" ? "your purchases" : "your sales"}
		>
			{newFirst(items, (sale) => newIds.has(sale.id)).map((sale) => {
				let how = "Listing";
				if (sale.forItems) {
					how = "Traded for items";
				} else if (sale.viaBuyOrder) {
					how = "Buy order";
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
								{side === "bought" ? "You paid" : "You got"}
							</span>
							<span className="font-semibold">
								{sale.forItems ? (
									"Items"
								) : (
									<span className="inline-flex items-center gap-1">
										<CreditsIcon className="size-3.5" />
										<Credits
											cents={
												side === "sold" ? sale.price - sale.fee : sale.price
											}
										/>
									</span>
								)}
							</span>
						</p>
					</li>
				);
			})}
		</Rows>
	);
}

/** /market/orders: held credits, buy orders by state, purchases and sales. */
export function MyMarketOrders({ view }: { view: OrdersView }) {
	return (
		<div className="space-y-4">
			<HeldBand />
			<nav aria-label="Lists" className="flex flex-wrap gap-2">
				{ORDER_VIEWS.map((v) => (
					<Link
						aria-current={v.value === view ? "page" : undefined}
						className={cn(
							buttonVariants({
								size: "sm",
								variant: v.value === view ? "default" : "outline",
							})
						)}
						href={`/market/orders?view=${v.value}` as Route}
						key={v.value}
						scroll={false}
					>
						{v.label}
						{v.value === "bought" || v.value === "sold" ? (
							<SectionCount sections={[v.value]} />
						) : null}
					</Link>
				))}
			</nav>
			<section
				aria-label={ORDER_VIEWS.find((v) => v.value === view)?.label}
				className="overflow-hidden rounded-2xl bg-card"
			>
				{view === "open" || view === "closed" ? (
					<OrderRows box={view} key={view} />
				) : (
					<SaleRows key={view} side={view} />
				)}
			</section>
		</div>
	);
}
