// Work package: market — Marketplace listings, mystery boxes, trade offers.
// Mounted at /api/market. Business logic lives in ../services/market/*,
// written in Effect: handlers run it with `runEffect(c, …)` (lib/effect/hono.ts).
// The trade offer routes are in ./market/trades.ts.
// MarketError extends DomainError and is rendered by the global onError.
// Every mutation is idempotent (Idempotency-Key header) on top of the
// services' own status-machine guards.

import {
	buyListingResultSchema,
	buyMysteryboxResultSchema,
	createListingResultSchema,
	createListingSchema,
	createMysteryboxResultSchema,
	createMysteryboxSchema,
	idResultSchema,
	inventoryEntrySchema,
	itemListingsSchema,
	itemsOf,
	listingGroupSchema,
	listingSchema,
	MYSTERYBOX_MESSAGE_MAX,
	MYSTERYBOX_NAME_MAX,
	marketShelvesSchema,
	mysteryboxDetailSchema,
	mysteryboxSchema,
	removeListingResultSchema,
	stakeItemSchema,
} from "@hype/contracts/market";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { runEffect } from "../lib/effect/hono";
import {
	type AppEnv,
	cacheFor,
	currentUser,
	notFound,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { listSearchQ } from "../lib/list-search-query";
import { describe } from "../lib/route-meta";
import { cleanText } from "../lib/sanitize";
import { parseDollars } from "../services/market/common";
import {
	buyListingEffect,
	createListingEffect,
	listingOverviewEffect,
	listingsForItemEffect,
	listingsOfUserEffect,
	removeListingEffect,
	resolveStoreItemEffect,
} from "../services/market/listings";
import {
	buyMysteryboxEffect,
	cancelMysteryboxEffect,
	createMysteryboxEffect,
	getMysteryboxEffect,
	listMysteryboxesEffect,
	stakeItemsForBoxEffect,
} from "../services/market/mysteryboxes";
import { marketShelvesEffect } from "../services/market/shelves";
import { tradeInventoryEffect } from "../services/market/trade-partner";
import {
	actorOf,
	buyLimit,
	cursorPageOf,
	idParam,
	searchedPageOf,
	searchQuery,
	writeLimit,
} from "./market/shared";
import { marketTradeRoutes } from "./market/trades";

/** Public market overview changes on every buy; a short shared cache is plenty. */
const OVERVIEW_CACHE_SECONDS = 30;

export const marketRoutes = new Hono<AppEnv>()
	/* ------------------------------- listings ------------------------------- */
	.get(
		"/listings",
		describe({
			response: itemsOf(listingGroupSchema),
			summary: "Items with active listings (count + lowest price)",
		}),
		async (c) => {
			const items = await runEffect(c, listingOverviewEffect);
			cacheFor(c, OVERVIEW_CACHE_SECONDS);
			return c.json({ items });
		}
	)
	.get(
		"/listings/mine",
		describe({
			response: cursorPageOf(listingSchema),
			summary: "The caller's active listings",
		}),
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) => {
			const { cursor, limit } = c.req.valid("query");
			return c.json(
				await runEffect(
					c,
					listingsOfUserEffect(currentUser(c).id, cursor, limit)
				)
			);
		}
	)
	.get(
		"/shelves",
		describe({
			response: marketShelvesSchema,
			summary:
				"The caller's market stall: shelves, listings on them, Shelf Expanders owned",
		}),
		requireUser,
		async (c) =>
			c.json(await runEffect(c, marketShelvesEffect(currentUser(c).id)))
	)
	.get(
		"/listings/item/:ref",
		describe({
			response: itemListingsSchema,
			summary: "Active listings of one item (ObjectId or legacy item_id)",
		}),
		validate("param", z.object({ ref: z.string().max(32) })),
		validate("query", cursorQuerySchema),
		async (c) => {
			const item = await runEffect(
				c,
				resolveStoreItemEffect(c.req.valid("param").ref)
			);
			if (!item) {
				throw notFound("Unknown item");
			}
			const { cursor, limit } = c.req.valid("query");
			const page = await runEffect(
				c,
				listingsForItemEffect(item.id, cursor, limit)
			);
			return c.json({
				item,
				listings: page.items,
				nextCursor: page.nextCursor,
			});
		}
	)
	.post(
		"/listings",
		describe({
			response: createListingResultSchema,
			status: 201,
			summary: "List an inventory item (price in dollars)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("json", createListingSchema),
		async (c) => {
			const { inventoryItemId, price, wants } = c.req.valid("json");
			const result = await runEffect(
				c,
				createListingEffect(
					actorOf(c),
					inventoryItemId,
					parseDollars(price),
					wants
				)
			);
			return c.json(result, 201);
		}
	)
	.post(
		"/listings/:id/buy",
		describe({
			response: buyListingResultSchema,
			summary: "Buy a listing with credits",
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					buyListingEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	)
	.delete(
		"/listings/:id",
		describe({
			response: removeListingResultSchema,
			summary: "Remove own listing (item returns to inventory)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					removeListingEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	)
	.get(
		"/inventory",
		describe({
			response: itemsOf(inventoryEntrySchema),
			summary: "The caller's inventory (sell dialog / trade builder)",
		}),
		requireUser,
		validate("query", searchQuery),
		async (c) =>
			c.json({
				items: await runEffect(
					c,
					tradeInventoryEffect(currentUser(c).id, c.req.valid("query").search)
				),
			})
	)

	/* ----------------------------- mystery boxes ---------------------------- */
	.get(
		"/mysteryboxes",
		describe({
			response: searchedPageOf(mysteryboxSchema),
			summary: "Unsold mystery boxes, newest first (q: name, message, seller)",
		}),
		validate("query", cursorQuerySchema.extend({ q: listSearchQ })),
		async (c) => {
			const { cursor, limit, q } = c.req.valid("query");
			return c.json(
				await runEffect(c, listMysteryboxesEffect(cursor, limit, q))
			);
		}
	)
	.get(
		"/mysteryboxes/stake-items",
		describe({
			response: itemsOf(stakeItemSchema),
			summary: "Inventory items for a new mystery box",
		}),
		requireUser,
		validate("query", searchQuery),
		async (c) =>
			c.json({
				items: await runEffect(
					c,
					stakeItemsForBoxEffect(currentUser(c).id, c.req.valid("query").search)
				),
			})
	)
	.post(
		"/mysteryboxes",
		describe({
			response: createMysteryboxResultSchema,
			status: 201,
			summary: "Put inventory items into a new mystery box",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("json", createMysteryboxSchema),
		async (c) => {
			const body = c.req.valid("json");
			const result = await runEffect(
				c,
				createMysteryboxEffect(actorOf(c), {
					itemIds: body.itemIds,
					message: cleanText(body.message, MYSTERYBOX_MESSAGE_MAX),
					name: cleanText(body.name, MYSTERYBOX_NAME_MAX),
					priceCents: parseDollars(body.price),
				})
			);
			return c.json(result, 201);
		}
	)
	.get(
		"/mysteryboxes/:id",
		describe({
			response: mysteryboxDetailSchema,
			summary: "Mystery box detail (contents for buyer/creator only)",
		}),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					getMysteryboxEffect(
						c.req.valid("param").id,
						c.get("user")?.id ?? null
					)
				)
			)
	)
	.post(
		"/mysteryboxes/:id/buy",
		describe({
			response: buyMysteryboxResultSchema,
			summary: "Buy a mystery box (contents revealed client-side)",
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					buyMysteryboxEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	)
	.delete(
		"/mysteryboxes/:id",
		describe({
			response: idResultSchema,
			summary: "Withdraw an unsold mystery box",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					cancelMysteryboxEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	)

	/* ------------------------------ trades (./market/trades.ts) ----------- */
	.route("/", marketTradeRoutes);
