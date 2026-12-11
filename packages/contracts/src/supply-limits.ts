/**
 * Supply Store limits and enums shared by the server and the clients.
 * No imports: client components read these without pulling zod in.
 */

export const SUPPLY_CURRENCIES = ["credits", "gems"] as const;
export type SupplyCurrency = (typeof SUPPLY_CURRENCIES)[number];

/** Derived from the sale window and the stock, never stored. */
export const SUPPLY_OFFER_STATES = [
	"scheduled",
	"live",
	"sold_out",
	"ended",
] as const;
export type SupplyOfferState = (typeof SUPPLY_OFFER_STATES)[number];

/** Must match the mongoose enum in `@hype/db` (asserted in the server tests). */
export const SUPPLY_ORDER_STATUSES = [
	"queued",
	"delivered",
	"cancelled",
	"refunded",
	"failed",
] as const;
export type SupplyOrderStatus = (typeof SUPPLY_ORDER_STATUSES)[number];

export const SUPPLY_TITLE_MAX = 80;
export const SUPPLY_PITCH_MAX = 140;
/** Different items in one offer. */
export const SUPPLY_MAX_LINES = 8;
/** Copies of one item in one offer (root). */
export const SUPPLY_MAX_LINE_QUANTITY = 25;
/** Copies of one item in one offer for staff below root. */
export const SUPPLY_NON_ROOT_LINE_QUANTITY = 5;
/** Longest delivery time: 7 days. 0 = instant. */
export const SUPPLY_MAX_DELIVERY_HOURS = 168;
export const SUPPLY_MAX_STOCK = 1_000_000;
export const SUPPLY_MAX_PER_PLAYER = 100;
/** Largest price in either currency (credits: cents, so $1,000,000). */
export const SUPPLY_MAX_PRICE = 100_000_000;
/** Players see a scheduled offer this long before it opens: 7 days. */
export const SUPPLY_PREVIEW_MS = 7 * 86_400_000;
/** Sold out and ended offers stay on the page this long: 1 day. */
export const SUPPLY_LINGER_MS = 86_400_000;
