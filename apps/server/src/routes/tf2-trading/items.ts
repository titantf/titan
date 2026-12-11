// The TF2 item catalog the Outpost searches: weapons, cosmetics and the trade
// goods (keys, metal, crates, tools), read from the game's own item files.
// Public, on the catalog's own rate limit (per account, per address signed
// out). Mounted at /api/tf2/trading/items.
//
//   GET /             items by name, class, slot or kind (the Wants picker)
//   GET /attributes   qualities, unusual effects, paints, killstreak tiers
//   GET /:defindex    one item

import {
	catalogAttributesSchema,
	catalogItemSchema,
	catalogSearchSchema,
	defindexParamSchema,
} from "@hype/contracts/tf2-trading/items";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { cacheFor, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { notFound } from "../../services/tf2/trading/errors";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import { catalogLimit, noQuery } from "./shared";

/** The catalog changes only when the game's files are rebuilt. */
const CATALOG_CACHE_SECONDS = 300;

export const itemRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: z.array(catalogItemSchema),
			summary: "TF2 items by name, class, slot or kind",
		}),
		catalogLimit,
		validate("query", catalogSearchSchema),
		async (c) => {
			const catalog = await tradingDeps().catalog();
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(catalog.search(c.req.valid("query")));
		}
	)
	.get(
		"/attributes",
		describe({
			response: catalogAttributesSchema,
			summary:
				"What an item filter offers: qualities, unusual effects, paints, killstreak tiers",
		}),
		catalogLimit,
		validate("query", noQuery),
		async (c) => {
			const catalog = await tradingDeps().catalog();
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(catalog.attributes());
		}
	)
	.get(
		"/:defindex",
		describe({
			response: catalogItemSchema,
			summary: "One TF2 item by its definition index",
		}),
		catalogLimit,
		validate("param", z.object({ defindex: defindexParamSchema })),
		validate("query", noQuery),
		async (c) => {
			const catalog = await tradingDeps().catalog();
			const item = catalog.item(c.req.valid("param").defindex);
			if (!item) {
				throw notFound("Item");
			}
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(item);
		}
	);
