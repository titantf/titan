// Response shapes of /api/market/posts/*: the single source is
// `@hype/contracts/trade-posts` (types only: no zod reaches the client bundle).
import type { Route } from "next";

export type {
	MarketPrice,
	SendPostOfferBody,
	TradePost,
	TradePostBody,
	TradePostCatalog,
	TradePostCloseReason,
	TradePostCount,
	TradePostDetail,
	TradePostHasItem,
	TradePostOffer,
	TradePostOfferContext,
	TradePostOfferState,
	TradePostPage,
	TradePostSort,
	TradePostStatus,
	TradePostUsage,
	TradePostUser,
	TradePostWant,
	TradePostWantInput,
} from "@hype/contracts/trade-posts";

/** Query key root of every trade post query (under the market key, so market actions refresh it). */
export const POSTS_KEY = ["market", "posts"] as const;

/** The open posts a search finds: one cache for the titan board and the list of both kinds. */
export const boardKey = (params: object) =>
	[...POSTS_KEY, "board", JSON.stringify(params)] as const;

/** Page of a post: its short share code. */
export const postHref = (post: { code: string }) =>
	`/market/posts/${post.code}` as Route;

/** The offer builder, opened from a post. */
export const postOfferHref = (post: { id: string }) =>
	`/trading/new?post=${post.id}` as Route;
