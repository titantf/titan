// The Outpost: the TF2 trading board inside Market. Mounted at
// /api/tf2/trading behind TF2_TRADING_API_ENABLED (routes/index.ts; off, every
// route answers 404 FEATURE_OFF). Trades are between players in Steam itself:
// the board lists them and never holds, moves or sells an item, takes no fee
// and sends no trade offer. Prices are keys and metal only.
//
//   /items         the TF2 item catalog (items.ts)
//   /listings      trade listings: has for wants (listings.ts)
//   /classifieds   buy and sell orders, order books (classifieds.ts)
//   /comments      a comment by id (comments.ts)
//   /bookmarks     the caller's bookmarked trades (bookmarks.ts)
//   /backpack      the caller's own Steam backpack (backpack.ts)
//   /traders       a trader's page head (traders.ts)
//   /moderation    reports and staff decisions (moderation.ts)

import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { backpackRoutes } from "./backpack";
import { bookmarkRoutes } from "./bookmarks";
import { classifiedRoutes } from "./classifieds";
import { commentRoutes } from "./comments";
import { itemRoutes } from "./items";
import { listingRoutes } from "./listings";
import { moderationRoutes } from "./moderation";
import { traderRoutes } from "./traders";

export { tf2TradingStatusRoutes } from "./status";

export const tf2TradingRoutes = new Hono<AppEnv>()
	.route("/items", itemRoutes)
	.route("/listings", listingRoutes)
	.route("/classifieds", classifiedRoutes)
	.route("/comments", commentRoutes)
	.route("/bookmarks", bookmarkRoutes)
	.route("/backpack", backpackRoutes)
	.route("/traders", traderRoutes)
	.route("/moderation", moderationRoutes);
