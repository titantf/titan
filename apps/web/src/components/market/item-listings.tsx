"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { type ReactNode, useRef } from "react";

import { GotItems } from "@/components/inventory/got-items";
import { useInvalidateInventory } from "@/components/inventory/hooks";
import { useItemReveal } from "@/components/unbox/item-reveal";
import { useMe } from "@/hooks/use-me";
import { useRefocusOnChange } from "@/hooks/use-refocus";
import { useT } from "@/i18n/provider";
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
	const t = useT();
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
	const invalidateInventory = useInvalidateInventory();
	/** The copy turns over with its buttons, bought or traded for (#2058). */
	const showGot = (
		got: MarketItem,
		copyId: string | null,
		{
			level = null,
			seller,
			title,
		}: { level?: number | null; seller?: string; title: string }
	) => {
		itemReveal.reveal({
			action: <GotItems items={[{ copyId, itemId: got.id }]} size="lg" />,
			item: {
				function: got.effect,
				image: got.image,
				level,
				name: got.name,
				quality: got.quality,
				shiny: got.shiny,
				type: got.type,
				unusual: got.unusual ?? null,
			},
			line: seller
				? t("From {seller}. It is in your inventory.", {
						seller: plainText(seller),
					})
				: t("It is in your inventory."),
			title,
		});
		invalidateInventory();
	};
	const buy = useMarketAction(
		({ id, wear }: { id: string; wear?: number }, attempt) => {
			market.touch();
			// The wear on this page: a weapon that lost much since is not sold.
			const seen = wear === undefined ? "" : `?wear=${wear}`;
			return api.post<BuyListingResult>(
				`/api/market/listings/${id}/buy${seen}`,
				undefined,
				attempt
			);
		},
		{
			// With the item known, the item card turns over instead (#852).
			onSuccess: (d, { id }) => {
				if (d.item) {
					showGot(d.item, d.copyId, {
						level: d.level,
						seller: listings.find((l) => l.id === id)?.seller.name,
						title: t("Bought"),
					});
				}
			},
			success: (d) =>
				d.item
					? null
					: t("{label} was successfully purchased.", { label: d.label }),
		}
	);
	const trade = useMarketAction(
		(vars: { give: string[]; id: string; wear?: number }, attempt) => {
			market.touch();
			return api.post<TradeForListingResult>(
				`/api/market/listings/${vars.id}/trade`,
				{ give: vars.give, wear: vars.wear },
				attempt
			);
		},
		{
			onSuccess: (d, { id }) => {
				if (d.item) {
					showGot(d.item, d.copyId, {
						level: d.item.level,
						seller: trades.items.find((l) => l.id === id)?.seller.name,
						title: t("Traded"),
					});
				}
			},
			success: (d) =>
				d.item
					? null
					: t("Traded. {label} is in your inventory.", { label: d.label }),
		}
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
				extra={first?.stopped ? undefined : extra}
				item={item}
				listFooter={<LoadMore noun="listings" query={query} />}
				listings={listingsBlock}
				listRef={listRef}
				market={{
					book: market.book,
					history: market.history,
					onCancelOrder: (order) => market.cancel.mutate(order.id),
					onPlaceOrder: (body) => market.place.mutateAsync(body),
					onSellNow: (inventoryItemId, minPrice) =>
						market.sellNow.mutate({ inventoryItemId, minPrice }),
					onTrade: (listing, give) =>
						trade.mutate({
							give,
							id: listing.id,
							wear: listing.item?.wear?.percent,
						}),
					pending:
						market.place.isPending ||
						market.cancel.isPending ||
						market.sellNow.isPending ||
						trade.isPending,
					sales: market.sales,
					summary: market.summary,
					trades: {
						data: trades.loaded,
						error: trades.query.error,
						retry: () => {
							trades.query.refetch();
						},
					},
					tradesFooter: <LoadMore noun="listings" query={trades.query} />,
					tradesMore: trades.query.hasNextPage,
					viewerState: market.viewer.data,
				}}
				onBuy={(listing) =>
					buy.mutate({ id: listing.id, wear: listing.item?.wear?.percent })
				}
				stopped={first?.stopped}
				viewer={
					me ? { credits: me.balances.credits, userId: me.user.id } : null
				}
			/>
		</>
	);
}
