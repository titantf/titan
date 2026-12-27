// Item history, the drops feed and the public item catalog (#1078). Mounted
// at /api/items. Read-only: these routes show what the item gateway recorded
// and the item definitions; nothing here moves an item or edits an entry.
import {
	catalogDetailSchema,
	catalogMineQuerySchema,
	catalogMineSchema,
	catalogOwnersQuerySchema,
	catalogOwnersSchema,
	catalogPageSchema,
	catalogQuerySchema,
} from "@hype/contracts/item-catalog-schemas";
import { itemDetailsResponseSchema } from "@hype/contracts/item-details";
import {
	dropsPageSchema,
	dropsQuerySchema,
	dropsSummarySchema,
	HISTORY_PAGE_MAX,
	HISTORY_PAGE_SIZE,
	itemHistorySchema,
	recentHistorySchema,
	SERIAL_MAX,
	weeklyDropsSchema,
} from "@hype/contracts/item-history";
import { itemNumbersSchema } from "@hype/contracts/item-sales";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	notFound,
	objectId,
	publicReadLimit,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { weeklyDropsOf } from "../services/game/economy/weekly-drops";
import { dropsSummary, listDrops } from "../services/inventory/drops-views";
import {
	getItemHistory,
	recentHistory,
} from "../services/inventory/history-views";
import { detailsOfSerial } from "../services/inventory/item-details";
import {
	catalogDetail,
	catalogNumbers,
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

// The reads browsers make themselves. The feed routes are shared through
// caches instead, and an item's page (PUBLIC_READS) has a limit of its own.
const readLimit = rateLimit({
	by: "ip",
	key: "items.read",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

/** The serial in the path; 404 for a number no copy can have. */
function serialOf(value: string): number {
	const serial = Number(value);
	if (!(serial >= 1 && serial <= SERIAL_MAX)) {
		throw notFound("No item has this serial.");
	}
	return serial;
}

/** Who is looking: private players are masked, owners see their own state. */
const viewerOf = (c: Context<AppEnv>) => {
	const user = c.get("user");
	return user ? { id: user.id, role: user.role } : null;
};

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

	/** The signed-in player's drops of this week, and how many are sure (#157). */
	.get(
		"/drops/weekly",
		describe({
			response: weeklyDropsSchema,
			summary: "The signed-in player's item drops of this week",
		}),
		requireUser,
		readLimit,
		async (c) => c.json(await weeklyDropsOf(c.get("profile")?.steamId))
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
		publicReadLimit("items.catalog"),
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

	/** Copies of the item the signed-in player owns; `?copy=` asks for one. */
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
		validate("query", catalogMineQuerySchema),
		async (c) => {
			const userId = c.get("profile")?.userId;
			if (!userId) {
				return c.json({ copies: 0, copy: null, sellableId: null });
			}
			const { copy } = c.req.valid("query");
			const mine = await ownedCopies(c.req.valid("param").ref, userId, copy);
			if (mine === null) {
				throw notFound("This item does not exist.");
			}
			return c.json(mine);
		}
	)

	/** How many the shop and the players sold, exist and are owned (#1631). */
	.get(
		"/catalog/:ref/numbers",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: itemNumbersSchema,
			summary: "Copies of a catalog item sold, in circulation and owned",
		}),
		readLimit,
		validate("param", catalogRefParam),
		async (c) => {
			const numbers = await catalogNumbers(c.req.valid("param").ref);
			if (!numbers) {
				throw notFound("This item does not exist.");
			}
			cacheFor(c, CATALOG_CACHE_SECONDS);
			return c.json(numbers);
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
			const history = await getItemHistory(
				serialOf(c.req.valid("param").serial),
				viewerOf(c),
				c.req.valid("query")
			);
			if (!history) {
				throw notFound("No item has this serial.");
			}
			return c.json(history);
		}
	)

	/**
	 * One copy's details for the hover card: what can be done with it, a kept
	 * weapon's stats and wear. The history above carries the same block.
	 */
	.get(
		"/history/:serial/details",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: itemDetailsResponseSchema,
			summary: "What one item copy is and what can be done with it",
		}),
		readLimit,
		validate("param", serialParam),
		async (c) => {
			const details = await detailsOfSerial(
				serialOf(c.req.valid("param").serial),
				viewerOf(c)
			);
			if (details === undefined) {
				throw notFound("No item has this serial.");
			}
			return c.json({ details });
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
