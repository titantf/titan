"use client";

import { Skeleton } from "@hype/ui/components/skeleton";
import type { Route } from "next";
import type { ReactNode, Ref } from "react";
import { useState } from "react";

import type { Listing, MarketItem } from "@/components/market/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { BlockError } from "./block-state";
import { BuyOrderDialog } from "./buy-order-dialog";
import { BuyOrders } from "./buy-orders";
import { ForSaleList } from "./for-sale-list";
import { ForTradeList } from "./for-trade-list";
import { ItemHero } from "./item-hero";
import { MarketStats } from "./market-stats";
import type { PriceRange } from "./price-history";
import { PriceHistoryCard } from "./price-history-card";
import { RecentSales } from "./recent-sales";
import { TradeForItDialog } from "./trade-for-it-dialog";
import type {
	Block,
	BuyOrder,
	BuyOrderBook,
	MarketSummary,
	MarketViewer,
	PlaceBuyOrderBody,
	PriceHistory,
	SaleRecord,
	ViewerState,
} from "./types";

export interface ItemMarketProps {
	book: Block<BuyOrderBook>;
	history: Block<PriceHistory> & {
		loading: boolean;
		range: PriceRange;
		setRange: (range: PriceRange) => void;
	};
	onCancelOrder: (order: BuyOrder) => void;
	onPlaceOrder: (body: PlaceBuyOrderBody) => void;
	onSellNow: (inventoryItemId: string, minPrice: number) => void;
	onTrade: (listing: Listing, give: string[]) => void;
	/** A buy order, sale or trade request is on its way. */
	pending: boolean;
	sales: Block<{ items: SaleRecord[] }>;
	summary: Block<MarketSummary>;
	/** Listings that ask for items instead of credits. */
	trades: Block<Listing[]>;
	tradesFooter?: ReactNode;
	viewerState: ViewerState | undefined;
}

/**
 * One item of the Marketplace: the item and its lowest price, the numbers,
 * the price history, what is for sale (for credits and for items), the buy
 * orders and the newest sales. Every block draws its own loading, error and
 * empty state.
 */
export function MarketItemView({
	item,
	listings,
	count,
	viewer,
	buyPending,
	onBuy,
	listFooter,
	listRef,
	market,
	extra,
}: {
	item: MarketItem;
	/** Active credit listings, cheapest first. */
	listings: Listing[];
	/** "12" or "12+" while more pages can load. */
	count: string;
	viewer: MarketViewer | null;
	buyPending: boolean;
	onBuy: (listing: Listing) => void;
	listFooter?: ReactNode;
	listRef?: Ref<HTMLUListElement>;
	market: ItemMarketProps;
	/** More about the item under the panels (trade posts that want it). */
	extra?: ReactNode;
}) {
	const [orderOpen, setOrderOpen] = useState(false);
	const [trading, setTrading] = useState<Listing | null>(null);
	const { summary, history, sales, book, viewerState } = market;
	const cheapest = listings.find((l) => l.seller.userId !== viewer?.userId);
	const myOrder = viewerState?.myOrder ?? null;
	const openOrder =
		viewer && viewerState && !myOrder ? () => setOrderOpen(true) : undefined;
	const copy = viewerState?.sellInventoryItemId ?? null;
	const sellNow = copy ? (viewerState?.sellNow ?? null) : null;
	const neverSold = sales.data?.items.length === 0;

	return (
		<PageContainer className="space-y-4">
			<BackLink href="/market">Marketplace</BackLink>
			<ItemHero
				cheapest={cheapest}
				count={count}
				item={item}
				onBuy={onBuy}
				onPlaceOrder={openOrder}
				onSellNow={
					copy && sellNow ? () => market.onSellNow(copy, sellNow) : undefined
				}
				pending={buyPending || market.pending}
				sellHref={copy ? (`/market?sell=${copy}` as Route) : undefined}
				sellNow={sellNow}
				viewer={viewer}
			/>
			{summary.data ? <MarketStats summary={summary.data} /> : null}
			{!summary.data && summary.error ? (
				<BlockError
					error={summary.error}
					onRetry={summary.retry}
					what="the market numbers"
				/>
			) : null}
			{summary.data || summary.error ? null : (
				<div aria-busy="true" className="grid grid-cols-2 gap-2 lg:grid-cols-4">
					{["a", "b", "c", "d"].map((key) => (
						<Skeleton className="h-[4.5rem] rounded-2xl" key={key} />
					))}
				</div>
			)}
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
				<div className="min-w-0 space-y-4">
					{history.data ? (
						<PriceHistoryCard
							loading={history.loading}
							neverSold={neverSold}
							onRangeChange={history.setRange}
							points={history.data.points}
							range={history.range}
						/>
					) : (
						<section className="bg-card rounded-2xl py-4">
							{history.error ? (
								<BlockError
									error={history.error}
									onRetry={history.retry}
									what="the price history"
								/>
							) : (
								<div aria-busy="true" className="px-4">
									<Skeleton className="h-72 rounded-xl" />
								</div>
							)}
						</section>
					)}
					<RecentSales median={summary.data?.median24h ?? null} sales={sales} />
				</div>
				<div className="min-w-0 space-y-4">
					<ForSaleList
						count={count}
						footer={listFooter}
						item={item}
						listings={listings}
						listRef={listRef}
						onBuy={onBuy}
						pending={buyPending}
						viewer={viewer}
					/>
					<ForTradeList
						footer={market.tradesFooter}
						listings={market.trades}
						onTrade={setTrading}
						pending={market.pending}
						viewer={viewer}
					/>
					<BuyOrders
						book={book}
						mine={myOrder}
						onCancel={market.onCancelOrder}
						onPlace={openOrder}
						pending={market.pending}
						signedIn={Boolean(viewer)}
					/>
				</div>
			</div>
			{extra}
			{viewer ? (
				<>
					<BuyOrderDialog
						cheapest={cheapest}
						credits={viewer.credits}
						item={item}
						onBuyNow={onBuy}
						onOpenChange={setOrderOpen}
						onSubmit={(body) => {
							market.onPlaceOrder(body);
							setOrderOpen(false);
						}}
						open={orderOpen}
						pending={market.pending}
						suggested={summary.data?.topOrder}
					/>
					<TradeForItDialog
						listing={trading}
						onConfirm={(listing, give) => {
							market.onTrade(listing, give);
							setTrading(null);
						}}
						onOpenChange={(open) => {
							if (!open) {
								setTrading(null);
							}
						}}
						pending={market.pending}
					/>
				</>
			) : null}
		</PageContainer>
	);
}
