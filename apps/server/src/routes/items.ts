// Item history and the drops feed. Mounted at /api/items. Read-only: these
// routes show what the item gateway recorded; nothing here moves an item or
// edits an entry.
import {
	dropsPageSchema,
	dropsQuerySchema,
	dropsSummarySchema,
	HISTORY_PAGE_MAX,
	HISTORY_PAGE_SIZE,
	itemHistorySchema,
	recentHistorySchema,
	SERIAL_MAX,
} from "@hype/contracts/item-history";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import { cacheFor, notFound, objectId, rateLimit, validate } from "../lib/http";
import { describe } from "../lib/route-meta";
import { dropsSummary, listDrops } from "../services/inventory/drops-views";
import {
	getItemHistory,
	recentHistory,
} from "../services/inventory/history-views";

/** Seconds a CDN or the web's data cache may reuse the public feed reads. */
export const DROPS_CACHE_SECONDS = 5;
export const DROPS_SUMMARY_CACHE_SECONDS = 15;
export const RECENT_HISTORY_CACHE_SECONDS = 30;

const serialParam = z.object({
	serial: z.string().regex(/^\d{1,12}$/u, "Invalid serial"),
});

const historyQuery = z.object({
	cursor: z.string().max(200).optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(HISTORY_PAGE_MAX)
		.default(HISTORY_PAGE_SIZE),
});

// The uncached reads. The feed routes are shared through caches instead.
const readLimit = rateLimit({
	by: "ip",
	key: "items.read",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

export const itemsRoutes = new Hono<AppEnv>()
	/** The drops feed, newest first (notable rows unless `quality` is given). */
	.get(
		"/drops",
		describe({
			response: dropsPageSchema,
			summary: "Recent item drops, unboxes, crafts and rewards",
		}),
		validate("query", cursorQuerySchema.extend(dropsQuerySchema.shape)),
		async (c) => {
			const { cursor, limit, ...query } = c.req.valid("query");
			cacheFor(c, DROPS_CACHE_SECONDS);
			return c.json(await listDrops(query, { cursor, limit }));
		}
	)

	/** Today in UTC, the rarest of the last 24 hours, the luckiest servers. */
	.get(
		"/drops/summary",
		describe({
			response: dropsSummarySchema,
			summary: "Drops summary: today (UTC), best of 24 hours, luckiest servers",
		}),
		async (c) => {
			cacheFor(c, DROPS_SUMMARY_CACHE_SECONDS);
			return c.json(await dropsSummary());
		}
	)

	/**
	 * One copy's history by serial. Public; private players are masked for
	 * everybody but themselves and staff, who also get the reference ids.
	 */
	.get(
		"/history/:serial",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: itemHistorySchema,
			summary: "Ownership history of one item copy",
		}),
		readLimit,
		validate("param", serialParam),
		validate("query", historyQuery),
		async (c) => {
			const serial = Number(c.req.valid("param").serial);
			if (!(serial >= 1 && serial <= SERIAL_MAX)) {
				throw notFound("No item has this serial.");
			}
			const user = c.get("user");
			const history = await getItemHistory(
				serial,
				user ? { id: user.id, role: user.role } : null,
				c.req.valid("query")
			);
			if (!history) {
				throw notFound("No item has this serial.");
			}
			return c.json(history);
		}
	)

	/** Latest sales, trades and wins of any copy of one store item. */
	.get(
		"/:storeItemId/recent-history",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: recentHistorySchema,
			summary: "Recent movements of any copy of a store item",
		}),
		readLimit,
		validate("param", z.object({ storeItemId: objectId })),
		async (c) => {
			const recent = await recentHistory(c.req.valid("param").storeItemId);
			if (!recent) {
				throw notFound("This item does not exist.");
			}
			cacheFor(c, RECENT_HISTORY_CACHE_SECONDS);
			return c.json(recent);
		}
	);
