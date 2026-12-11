// The Marketplace list. Mounted at /api/market by ../index.ts.
//
//   GET /browse   the grid: items with active listings, filtered, sorted, paged
//   GET /pulse    header facts, the ticker of recent sales, the shelves
//
// Both routes only read. Nothing here moves credits or items: every buy, sell
// and trade goes through ../market.ts and ./orders.ts (the market package's
// own routes). The business logic is in ../../services/market/browse.ts and
// pulse.ts.
import type { BrowsePage, MarketPulse } from "@hype/contracts/market-browse";
import {
	browsePageSchema,
	browseQuerySchema,
	marketPulseSchema,
} from "@hype/contracts/market-browse";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { cacheFor, unauthorized, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { browseMarket } from "../../services/market/browse";
import { marketPulse } from "../../services/market/pulse";

/** A shared cache may reuse a viewer-independent answer for this long. */
export const BROWSE_CACHE_SECONDS = 15;

export const marketBrowseRoutes = new Hono<AppEnv>()
	.get(
		"/browse",
		describe({
			errors: [{ code: "UNAUTHORIZED", status: 401 }],
			response: browsePageSchema,
			summary:
				"Items with active listings: filters, sorts and pages (afford and tradable need a session)",
		}),
		validate("query", browseQuerySchema),
		async (c) => {
			const query = c.req.valid("query");
			const user = c.get("user");
			const personal = query.afford || query.tradable;
			if (personal && !user) {
				throw unauthorized(
					"Sign in to filter by what you can afford or trade."
				);
			}
			const body: BrowsePage = await browseMarket(
				query,
				user
					? { credits: c.get("profile")?.credits ?? 0, userId: user.id }
					: null
			);
			// The answer depends on the caller only with a personal filter.
			if (!personal) {
				cacheFor(c, BROWSE_CACHE_SECONDS);
			}
			return c.json(body);
		}
	)
	.get(
		"/pulse",
		describe({
			response: marketPulseSchema,
			summary:
				"Marketplace facts, the newest sales and the shelves (just listed, most traded, wanted)",
		}),
		async (c) => {
			const body: MarketPulse = await marketPulse();
			cacheFor(c, BROWSE_CACHE_SECONDS);
			return c.json(body);
		}
	);
