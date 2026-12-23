"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { type ReactNode, useRef } from "react";

import { useItemReveal } from "@/components/unbox/item-reveal";
import { useMe } from "@/hooks/use-me";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { api } from "@/lib/api-client";

import { MarketItemView } from "./item-market/market-item-view";
import type {
	Block,
	ItemMarketInitial,
	TradeForListingResult,
} from "./item-market/types";
import { useItemMarket } from "./item-market/use-item-market";
import type {
	BuyListingResult,
	CursorPage,
	ItemListings as ItemListingsPage,
	Listing,
	MarketItem,
} from "./types";
import { LoadMore, useCursorList } from "./use-cursor-list";
import { MARKET_KEY, useMarketAction } from "./use-market-action";

/**
 * market.php?id=: one item of the Marketplace. This is the data side
 * (listings, sales history, buy orders, the viewer's own state and every
 * action); `MarketItemView` draws it. Like every other block, the listings
 * can fail alone: without `initial` they are read here, and a failed read
 * shows in the For sale panel with Retry.
 */
export function ItemListings({
	item,
	initial,
	market: initialMarket = {},
	extra,
}: {
	item: MarketItem;
	/** The first page of listings as the server page read it (absent: failed). */
	initial?: ItemListingsPage;
	/** Summary, chart, sales and buy orders as the server page loaded them. */
	market?: ItemMarketInitial;
	extra?: ReactNode;
}) {
	const { data: me } = useMe();
	const {
		first,
		items: listings,
		query,
	} = useCursorList<Listing, ItemListingsPage>({
		initial,
		path: `/api/market/listings/item/${item.id}`,
		queryKey: [...MARKET_KEY, "item", item.id],
		select: (page) => ({ items: page.listings, nextCursor: page.nextCursor }),
	});
	// Listings that ask for items, with what the viewer has of each want.
	const trades = useCursorList<Listing, CursorPage<Listing>>({
		params: { kind: "items" },
		path: `/api/market/items/${item.id}/listings`,
		queryKey: [...MARKET_KEY, "item-trades", item.id, me?.user.id ?? null],
	});
	const market = useItemMarket(item.id, initialMarket, Boolean(me));
	const itemReveal = useItemReveal();
	const buy = useMarketAction(
		(id: string, attempt) => {
			market.touch();
			return api.post<BuyListingResult>(
				`/api/market/listings/${id}/buy`,
				undefined,
				attempt
			);
		},
		{
			// With the item known, the item card turns over instead (#852).
			onSuccess: (d, id) => {
				if (!d.item) {
					return;
				}
				const seller = listings.find((l) => l.id === id)?.seller.name;
				itemReveal.reveal({
					item: {
						function: d.item.effect,
						image: d.item.image,
						level: d.level ?? null,
						name: d.item.name,
						quality: d.item.quality,
						type: d.item.type,
						unusual: d.item.unusual ?? null,
					},
					line: seller
						? `From ${plainText(seller)}. It is in your inventory.`
						: "It is in your inventory.",
					title: "Bought",
				});
			},
			success: (d) =>
				d.item ? null : `${d.label} was successfully purchased.`,
		}
	);
	const trade = useMarketAction(
		(vars: { give: string[]; id: string }, attempt) => {
			market.touch();
			return api.post<TradeForListingResult>(
				`/api/market/listings/${vars.id}/trade`,
				{ give: vars.give },
				attempt
			);
		},
		{ success: (d) => `Traded. ${d.label} is in your inventory.` }
	);
	const listingsBlock: Block<Listing[]> = {
		data: first === undefined ? undefined : listings,
		error: query.error,
		retry: () => {
			query.refetch();
		},
	};
	// The bought listing (and its Buy button) leaves the list: focus the next
	// listing's Buy button, or the list, instead of <body>.
	const listRef = useRef<HTMLUListElement>(null);
	useRefocusOnChange(listings.map((l) => l.id).join(","), () => {
		const list = listRef.current;
		return list?.querySelector<HTMLElement>("button") ?? list;
	});

	return (
		<>
			{itemReveal.layer}
			<MarketItemView
				buyPending={buy.isPending}
				count={
					first === undefined
						? null
						: `${listings.length}${query.hasNextPage ? "+" : ""}`
				}
				extra={extra}
				item={item}
				listFooter={<LoadMore query={query} />}
				listings={listingsBlock}
				listRef={listRef}
				market={{
					book: market.book,
					history: market.history,
					onCancelOrder: (order) => market.cancel.mutate(order.id),
					onPlaceOrder: (body) => market.place.mutate(body),
					onSellNow: (inventoryItemId, minPrice) =>
						market.sellNow.mutate({ inventoryItemId, minPrice }),
					onTrade: (listing, give) => trade.mutate({ give, id: listing.id }),
					pending:
						market.place.isPending ||
						market.cancel.isPending ||
						market.sellNow.isPending ||
						trade.isPending,
					sales: market.sales,
					summary: market.summary,
					trades: {
						data: trades.query.isSuccess ? trades.items : undefined,
						error: trades.query.error,
						retry: () => {
							trades.query.refetch();
						},
					},
					tradesFooter: <LoadMore query={trades.query} />,
					viewerState: market.viewer.data,
				}}
				onBuy={(listing) => buy.mutate(listing.id)}
				viewer={
					me ? { credits: me.balances.credits, userId: me.user.id } : null
				}
			/>
		</>
	);
}
