// Trade post limits without zod, for client bundles (`@hype/contracts/trade-posts`
// re-exports them next to its schemas).

import { OUTPOST_BUMP_MINUTES, OUTPOST_MAX_OPEN } from "./outpost-limits";

/** Items a player can put on the Has side of one post. */
export const TRADE_POST_MAX_HAS = 16;
/** Wanted things on one post (items, credits, gems, "offers"). */
export const TRADE_POST_MAX_WANTS = 16;
export const TRADE_POST_NOTES_MAX = 500;
/** Open posts one player can have at a time (more with Titan+: ./outpost-limits). */
export const TRADE_POST_MAX_OPEN = OUTPOST_MAX_OPEN;
/** Open posts of one player that may show the same inventory item. */
export const TRADE_POST_MAX_POSTS_PER_ITEM = 2;
/** One bump per post in this many minutes. Bumps are free and cannot be bought. */
export const TRADE_POST_BUMP_MINUTES = OUTPOST_BUMP_MINUTES;
/** A post closes after this many days without a bump. */
export const TRADE_POST_EXPIRY_DAYS = 14;
/** Largest credits amount on a post, in cents ($100,000). */
export const TRADE_POST_MAX_CREDITS = 10_000_000;
/** Largest gems amount on a post. */
export const TRADE_POST_MAX_GEMS = 100_000_000;
/** Pending offers one player can have on one post. */
export const TRADE_POST_MAX_PENDING_OFFERS = 1;
/** How many of its offers a post lists for its owner. */
export const TRADE_POST_OFFERS_SHOWN = 50;
/** Most items the catalogue search of a post finds, closest names first. */
export const TRADE_POST_CATALOG_SHOWN = 30;
/** In game: one `!wts` broadcast per player per server in this many minutes. */
export const TRADE_POST_BROADCAST_MINUTES = 10;

export const TRADE_POST_STATUSES = ["open", "closed", "traded"] as const;
export type TradePostStatus = (typeof TRADE_POST_STATUSES)[number];

/** Why a post is closed: by its owner, by the expiry job, because every item left the inventory, by staff, or because its owner is not in the guild it was for any more. */
export const TRADE_POST_CLOSE_REASONS = [
	"owner",
	"expired",
	"items_gone",
	"staff",
	"guild",
] as const;
export type TradePostCloseReason = (typeof TRADE_POST_CLOSE_REASONS)[number];

export const TRADE_POST_WANT_KINDS = [
	"item",
	"credits",
	"gems",
	"offers",
] as const;
export type TradePostWantKind = (typeof TRADE_POST_WANT_KINDS)[number];

export const TRADE_POST_SORTS = ["bumped", "newest"] as const;
export type TradePostSort = (typeof TRADE_POST_SORTS)[number];
