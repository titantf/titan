// The market data of one item beyond its listings. The API shapes are
// `@hype/contracts/market-exchange`; the rest is what the views pass around.
import type {
	BuyOrder,
	BuyOrderBook,
	ItemViewerState,
	MarketSummary,
	PriceHistory,
	SaleRecord,
} from "@hype/contracts/market-exchange";

import type { PricePoint, PriceRange } from "./price-history";

export type {
	BuyOrder,
	BuyOrderBook,
	BuyOrderLevel,
	ItemViewerState,
	MarketSummary,
	MyOrdersSummary,
	MySale,
	PlaceBuyOrderBody,
	PriceHistory,
	SaleRecord,
	SellToOrderResult,
	TradeForListingResult,
	TradeOptions,
} from "@hype/contracts/market-exchange";

export interface PriceHistoryState {
	/** A new range is loading: the old points stay up, dimmed. */
	loading?: boolean;
	onRangeChange: (range: PriceRange) => void;
	points: PricePoint[];
	range: PriceRange;
}

/** Who is looking: null when signed out. */
export interface MarketViewer {
	/** Spendable credits, in cents. */
	credits: number;
	userId: string;
}

/** One block of the page as its query has it. */
export interface Block<T> {
	data: T | undefined;
	error: unknown;
	retry: () => void;
}

/** What the server page loaded for the first paint (a failed read is absent). */
export interface ItemMarketInitial {
	book?: BuyOrderBook;
	history?: PriceHistory;
	sales?: { items: SaleRecord[] };
	summary?: MarketSummary;
	/** What the signed-in viewer has and ordered of it. */
	viewer?: ItemViewerState;
}

/** The viewer's state on this item, with the order type the panels use. */
export type ViewerState = ItemViewerState & { myOrder: BuyOrder | null };
