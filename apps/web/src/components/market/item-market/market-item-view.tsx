"use client";

import { isPetType, PET_EGG_ITEM_TYPE } from "@hype/contracts/pets";
import dynamic from "next/dynamic";
import { type ReactNode, type Ref, useState } from "react";

import { useOpenedOnce } from "@/components/core/lazy-dialog";
import type { Listing, MarketItem } from "@/components/market/types";
import { BackLink } from "@/components/site/back-link";
import { PageContainer } from "@/components/site/page-header";
import { useT } from "@/i18n/provider";
import { BuyOrders } from "./buy-orders";
import { ForSaleList } from "./for-sale-list";
import { ForTradeList } from "./for-trade-list";
import { ItemHero } from "./item-hero";
import {
	MarketStatsBlock,
	PriceHistoryBlock,
	type PriceHistoryState,
} from "./market-item-blocks";
import { Panel } from "./panel";
import { RecentSales } from "./recent-sales";
import type {
	Block,
	BuyOrder,
	BuyOrderBook,
	MarketSummary,
	MarketViewer,
	PlaceBuyOrderBody,
	SaleRecord,
	ViewerState,
} from "./types";

// Only an egg's page loads the odds of its pets.
const EggOdds = dynamic(() =>
	import("@/components/pets/egg-odds").then((m) => m.EggOdds)
);
/* The two forms are chunks of their own, loaded on first open. */
const BuyOrderDialog = dynamic(
	() => import("./buy-order-dialog").then((m) => m.BuyOrderDialog),
	{ ssr: false }
);
const TradeForItDialog = dynamic(
	() => import("./trade-for-it-dialog").then((m) => m.TradeForItDialog),
	{ ssr: false }
);

export interface ItemMarketProps {
	book: Block<BuyOrderBook>;
	history: PriceHistoryState;
	onCancelOrder: (order: BuyOrder) => void;
	onPlaceOrder: (body: PlaceBuyOrderBody) => Promise<unknown>;
	onSellNow: (inventoryItemId: string, minPrice: number) => void;
	onTrade: (listing: Listing, give: string[]) => void;
	/** A buy order, sale or trade request is on its way. */
	pending: boolean;
	sales: Block<{ items: SaleRecord[] }>;
	summary: Block<MarketSummary>;
	/** Listings that ask for items instead of credits. */
	trades: Block<Listing[]>;
	tradesFooter?: ReactNode;
	/** More listings that ask for items can load. */
	tradesMore?: boolean;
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
	stopped,
}: {
	item: MarketItem;
	/** Active credit listings, cheapest first (a block: it can fail alone). */
	listings: Block<Listing[]>;
	/** "12" or "12+" while more pages can load; null until they are known. */
	count: string | null;
	viewer: MarketViewer | null;
	buyPending: boolean;
	onBuy: (listing: Listing) => void;
	listFooter?: ReactNode;
	listRef?: Ref<HTMLUListElement>;
	market: ItemMarketProps;
	/** More about the item under the panels (trade posts that want it). */
	extra?: ReactNode;
	/** Why the item can't be sold any more: the line instead of every button. */
	stopped?: string;
}) {
	const t = useT();
	const [orderOpen, setOrderOpen] = useState(false);
	const [trading, setTrading] = useState<Listing | null>(null);
	const orderMounted = useOpenedOnce(orderOpen);
	const tradeMounted = useOpenedOnce(Boolean(trading));
	const { summary, history, sales, book, viewerState } = market;
	const cheapest = stopped
		? undefined
		: (listings.data ?? []).find((l) => l.seller.userId !== viewer?.userId);
	const myOrder = viewerState?.myOrder ?? null;
	// No two pets are the same (#1608): nobody orders one unseen.
	const pet = isPetType(item.type);
	const openOrder =
		viewer && viewerState && !(myOrder || pet || stopped)
			? () => setOrderOpen(true)
			: undefined;
	const copy = stopped ? null : (viewerState?.sellInventoryItemId ?? null);
	const sellNow = copy ? (viewerState?.sellNow ?? null) : null;
	const neverSold = sales.data?.items.length === 0;

	return (
		<PageContainer className="space-y-4">
			<BackLink href="/market">{t("Market")}</BackLink>
			<ItemHero
				cheapest={cheapest}
				copyId={copy}
				count={count}
				item={item}
				onBuy={onBuy}
				onPlaceOrder={openOrder}
				onSellNow={
					copy && sellNow ? () => market.onSellNow(copy, sellNow) : undefined
				}
				pending={buyPending || market.pending}
				sellMarks={viewerState?.sellMarks}
				sellNow={sellNow}
				stopped={stopped}
				viewer={viewer}
			/>
			{item.type === PET_EGG_ITEM_TYPE ? (
				<Panel id="egg-odds" title={t("What can hatch")}>
					<div className="px-4 pb-2">
						<EggOdds fn={item.effect} />
					</div>
				</Panel>
			) : null}
			<MarketStatsBlock summary={summary} />
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
				<div className="min-w-0 space-y-4">
					<PriceHistoryBlock history={history} neverSold={neverSold} />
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
						stopped={stopped}
						viewer={viewer}
					/>
					<ForTradeList
						footer={market.tradesFooter}
						listings={market.trades}
						more={market.tradesMore}
						onTrade={setTrading}
						pending={market.pending}
						viewer={viewer}
					/>
					{pet ? null : (
						<BuyOrders
							book={book}
							mine={myOrder}
							onCancel={market.onCancelOrder}
							onPlace={openOrder}
							pending={market.pending}
							signedIn={Boolean(viewer)}
							stopped={Boolean(stopped)}
						/>
					)}
				</div>
			</div>
			{extra}
			{viewer && orderMounted ? (
				<BuyOrderDialog
					cheapest={cheapest}
					credits={viewer.credits}
					item={item}
					onBuyNow={onBuy}
					onOpenChange={setOrderOpen}
					onSubmit={async (body) => {
						try {
							await market.onPlaceOrder(body);
							setOrderOpen(false);
						} catch {
							// The toast says why; what was filled in stays.
						}
					}}
					open={orderOpen}
					pending={market.pending}
					suggested={summary.data?.topOrder}
				/>
			) : null}
			{viewer && tradeMounted ? (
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
			) : null}
		</PageContainer>
	);
}
