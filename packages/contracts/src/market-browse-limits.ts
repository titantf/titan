// The Marketplace list (`/api/market/browse`, `/api/market/pulse`): limits
// and option lists without zod, for client bundles
// (`@hype/contracts/market-browse` re-exports them next to its schemas).

/** How the grid can be ordered. `recent` (newest listing first) is the default. */
export const BROWSE_SORTS = [
	"recent",
	"price_asc",
	"price_desc",
	"count",
	"name",
] as const;
export type BrowseSort = (typeof BROWSE_SORTS)[number];
export const BROWSE_DEFAULT_SORT: BrowseSort = "recent";

/** What a listing asks for: credits, other items, or either. */
export const BROWSE_MODES = ["any", "credits", "items"] as const;
export type BrowseMode = (typeof BROWSE_MODES)[number];

/** Items on one page of the grid (2, 3, 4 and 6 columns all end on a full row). */
export const BROWSE_PAGE_SIZE = 24;
export const BROWSE_MAX_LIMIT = 60;
/** Longest search text. */
export const BROWSE_SEARCH_MAX = 60;
/** Highest price a price filter accepts, in cents ($1,000,000). */
export const BROWSE_MAX_PRICE = 100_000_000;
/** Most items with listings the list holds (the ones with most listings first). */
export const BROWSE_MAX_GROUPS = 2000;
/** UTC days of sales behind the small price line of a card. */
export const BROWSE_SPARK_DAYS = 7;

/** Newest sales in the ticker. */
export const PULSE_TICKER_LIMIT = 20;
/** Entries in each shelf above the grid. */
export const PULSE_SHELF_LIMIT = 12;
