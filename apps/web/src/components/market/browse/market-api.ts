// Every API path the Marketplace list reads, in one place. The list's own
// routes (`browse`, `pulse`) only read; the rest are the market package's
// routes (routes/market.ts, routes/market/exchange.ts, routes/market/posts.ts).
// Nothing in this slice moves credits or items by itself.
import type { BrowsePage, MarketPulse } from "@hype/contracts/market-browse";
import type {
	BuyOrder,
	ItemViewerState,
	MarketSummary,
	MyOrdersSummary,
	SaleRecord,
	SellToOrderResult,
} from "@hype/contracts/market-exchange";
import type { CursorPage } from "@hype/contracts/pagination";

import { api } from "@/lib/api-client";

export const MARKET_PATHS = {
	browse: "/api/market/browse",
	itemMe: (itemId: string) => `/api/market/items/${itemId}/me`,
	itemSales: (itemId: string) => `/api/market/items/${itemId}/sales`,
	itemSummary: (itemId: string) => `/api/market/items/${itemId}/summary`,
	myListings: "/api/market/listings/mine",
	myOrders: "/api/market/orders/mine",
	myOrdersSummary: "/api/market/orders/summary",
	mySales: "/api/market/sales/mine",
	postsCount: "/api/market/posts/count",
	pulse: "/api/market/pulse",
	sellToOrder: "/api/market/orders/sell",
} as const;

/** Where the buy orders page of the market package is. */
export const ORDERS_HREF = "/market/orders";
export const POSTS_HREF = "/market/posts";

type Query = Record<string, string | number | undefined>;

/**
 * The list's two reads are publicly cacheable for a few seconds (shared
 * caches, the server page). The browser asks the server every time instead
 * of answering from its own cache: after the viewer listed, bought or removed
 * something the grid must show it at once. An unchanged answer comes back as
 * a short 304.
 */
const REVALIDATE: RequestInit = { cache: "no-cache" };

export const fetchBrowse = (query: Query) =>
	api.get<BrowsePage>(MARKET_PATHS.browse, query, REVALIDATE);
export const fetchPulse = () =>
	api.get<MarketPulse>(MARKET_PATHS.pulse, undefined, REVALIDATE);
export const fetchPostsCount = () =>
	api.get<{ open: number }>(MARKET_PATHS.postsCount);

export const fetchItemSummary = (itemId: string) =>
	api.get<MarketSummary>(MARKET_PATHS.itemSummary(itemId));
export const fetchItemSales = (itemId: string) =>
	api.get<{ items: SaleRecord[] }>(MARKET_PATHS.itemSales(itemId));
export const fetchItemViewer = (itemId: string) =>
	api.get<ItemViewerState>(MARKET_PATHS.itemMe(itemId));

export const fetchMyOrdersSummary = () =>
	api.get<MyOrdersSummary>(MARKET_PATHS.myOrdersSummary);
export const fetchMyOpenOrders = (limit: number) =>
	api.get<CursorPage<BuyOrder>>(MARKET_PATHS.myOrders, { box: "open", limit });

export interface SellToOrderVars {
	inventoryItemId: string;
	/** The buy order price the seller was shown, in cents: never paid less. */
	minPrice: number;
}

/** The market package's "sell now to a waiting buyer". */
export const sellToOrder = (
	vars: SellToOrderVars,
	attempt: { idempotencyKey: string }
) => api.post<SellToOrderResult>(MARKET_PATHS.sellToOrder, vars, attempt);

export type { MySale, MySaleSide } from "@hype/contracts/market-exchange";
