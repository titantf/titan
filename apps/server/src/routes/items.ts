// Item history, the drops feed and the public item catalog (#1078). Mounted
// at /api/items. Read-only: these routes show what the item gateway recorded
// and the item definitions; nothing here moves an item or edits an entry.
import {
	catalogDetailSchema,
	catalogMineSchema,
	catalogOwnersQuerySchema,
	catalogOwnersSchema,
	catalogPageSchema,
	catalogQuerySchema,
} from "@hype/contracts/item-catalog-schemas";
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

import {
	type AppEnv,
	cacheFor,
	notFound,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { dropsSummary, listDrops } from "../services/inventory/drops-views";
import {
	getItemHistory,
	recentHistory,
} from "../services/inventory/history-views";
import {
	catalogDetail,
	listCatalogItems,
	ownedCopies,
} from "../services/item-catalog";
import { catalogOwners } from "../services/item-catalog/owners";

/** Seconds a CDN or the web's data cache may reuse the public feed reads. */
export const DROPS_CACHE_SECONDS = 5;
export const DROPS_SUMMARY_CACHE_SECONDS = 15;
export const RECENT_HISTORY_CACHE_SECONDS = 30;
/** The item catalog: one shared read of every definition per minute. */
export const CATALOG_CACHE_SECONDS = 60;

/** An item definition id or its legacy number. */
const catalogRefParam = z.object({
	ref: z.string().regex(/^(?:[a-f0-9]{24}|\d{1,9})$/i, "Invalid item"),
});

const serialParam = z.object({
	serial: z.string().regex(/^\d{1,12}$/, "Invalid serial"),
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

	/** Every item definition: search, filters, sort and the filters' values. */
	.get(
		"/catalog",
		describe({
			response: catalogPageSchema,
			summary: "Item catalog: every item definition, filtered and sorted",
		}),
		validate("query", catalogQuerySchema),
		async (c) => {
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(await listCatalogItems(c.req.valid("query")));
		}
	)

	/** One item definition: how to get it, market value, copies in play. */
	.get(
		"/catalog/:ref",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: catalogDetailSchema,
			summary: "Item catalog entry of one item definition",
		}),
		readLimit,
		validate("param", catalogRefParam),
		async (c) => {
			const detail = await catalogDetail(c.req.valid("param").ref);
			if (!detail) {
				throw notFound("This item does not exist.");
			}
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(detail);
		}
	)

	/** Copies of the item the signed-in player owns. */
	.get(
		"/catalog/:ref/mine",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: catalogMineSchema,
			summary: "Copies of a catalog item the signed-in player owns",
		}),
		requireUser,
		readLimit,
		validate("param", catalogRefParam),
		async (c) => {
			const userId = c.get("profile")?.userId;
			if (!userId) {
				return c.json({ copies: 0, sellableId: null });
			}
			const mine = await ownedCopies(c.req.valid("param").ref, userId);
			if (mine === null) {
				throw notFound("This item does not exist.");
			}
			return c.json(mine);
		}
	)

	/**
	 * Who owns the item, most copies first. The same for every viewer: private
	 * players count in the totals and are never named, not even for staff.
	 */
	.get(
		"/catalog/:ref/owners",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: catalogOwnersSchema,
			summary: "Players who own a catalog item, most copies first",
		}),
		readLimit,
		validate("param", catalogRefParam),
		validate("query", catalogOwnersQuerySchema),
		async (c) => {
			const owners = await catalogOwners(
				c.req.valid("param").ref,
				c.req.valid("query")
			);
			if (!owners) {
				throw notFound("This item does not exist.");
			}
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(owners);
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
