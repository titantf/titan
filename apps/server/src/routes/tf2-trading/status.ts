// Whether the Outpost is switched on. Mounted beside the board, at
// /api/tf2/trading-status, so it answers also while the board itself is held
// off (404 FEATURE_OFF): the website asks here before it shows the Outpost.
// Limited per account (per address signed out) on a bucket of its own.

import type { TradingStatus } from "@hype/contracts/tf2-trading/status";
import { tradingStatusSchema } from "@hype/contracts/tf2-trading/status";
import { Hono } from "hono";

import { featureOn } from "../../lib/feature-gate";
import type { AppEnv } from "../../lib/http";
import { cacheFor, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { noQuery, statusLimit } from "./shared";

const STATUS_CACHE_SECONDS = 30;

export const tf2TradingStatusRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		response: tradingStatusSchema,
		summary: "Whether the TF2 trading board (the Outpost) is switched on",
	}),
	statusLimit,
	validate("query", noQuery),
	(c) => {
		const status: TradingStatus = {
			enabled: featureOn("TF2_TRADING_API_ENABLED"),
		};
		cacheFor(c, STATUS_CACHE_SECONDS);
		return c.json(status);
	}
);
