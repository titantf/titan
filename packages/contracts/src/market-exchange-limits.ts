// Marketplace sales history and buy orders: limits without zod, for client
// bundles (`@hype/contracts/market-exchange` re-exports them next to its
// schemas). The player docs quote these numbers (economy/market.mdx).

/** Most items one buy order may ask for. */
export const BUY_ORDER_MAX_QUANTITY = 100;
/** Most open buy orders one player may have at a time (one per item). */
export const BUY_ORDER_MAX_OPEN = 20;
/** An open buy order expires this many days after it was placed. */
export const BUY_ORDER_TTL_DAYS = 30;
/**
 * Share of a sale kept from the seller, in basis points (100 = 1%). The
 * market has no fee: every payout goes through `paySeller`
 * (apps/server services/market/settlement.ts), which reads this one number.
 */
export const MARKET_FEE_BPS = 0;

/**
 * Wash-trade guard of the price history. A sale between two accounts that
 * already traded with each other in the last WASH_PAIR_WINDOW_DAYS days, and
 * a sale under OUTLIER_MEDIAN_PERCENT % of the item's 30-day median, count in
 * no median and no chart (they still show in recent sales, marked).
 */
export const WASH_PAIR_WINDOW_DAYS = 7;
export const OUTLIER_MEDIAN_PERCENT = 1;

/** A listing that sells for items asks for at most this many different items. */
export const LISTING_WANT_MAX_KINDS = 4;
/** Most copies of one item such a listing may ask for. */
export const LISTING_WANT_MAX_QUANTITY = 10;

/** Ranges of the price chart: hourly buckets for 7 days, daily beyond. */
export const PRICE_HISTORY_RANGES = ["7d", "30d", "all"] as const;
export type PriceHistoryRange = (typeof PRICE_HISTORY_RANGES)[number];
/** "All" goes back at most this many days (one daily bucket each). */
export const PRICE_HISTORY_MAX_DAYS = 730;
/** Newest sales shown on an item page. */
export const RECENT_SALES_LIMIT = 20;
/** Price levels shown in the buy order list of an item. */
export const BUY_ORDER_DEPTH_LEVELS = 10;
