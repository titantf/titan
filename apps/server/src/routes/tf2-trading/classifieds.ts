// Classifieds of the Outpost: buy and sell orders for one item at a price in
// keys and metal. Mounted at /api/tf2/trading/classifieds.
//
//   GET    /             live orders (public): item filters, q, intent
//   GET    /book         the order book of one item spec (public)
//   POST   /             post an order; answers the counter orders it meets
//   GET    /:id/matches  the live counter orders an order meets
//   PATCH  /:id          edit the caller's live order (note, price, link)
//   + the shared post routes (post-routes.ts)

import type {
	ClassifiedCreated,
	OrderBook,
} from "@hype/contracts/tf2-trading/classified";
import {
	classifiedBrowseSchema,
	classifiedCreatedSchema,
	classifiedInputSchema,
	classifiedPageSchema,
	classifiedSchema,
	classifiedUpdateSchema,
	orderBookQuerySchema,
	orderBookSchema,
} from "@hype/contracts/tf2-trading/classified";
import { cursorWindow } from "@hype/contracts/tf2-trading/query";
import type { Tf2ClassifiedDoc } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	classifiedBrowseFilter,
	createClassified,
	presentClassified,
	updateClassified,
	verifySellItemStillOwned,
} from "../../services/tf2/trading/classifieds/classified-service";
import {
	findMatches,
	orderBook,
} from "../../services/tf2/trading/classifieds/order-book";
import { describeSpec } from "../../services/tf2/trading/items/describe";
import { resolveSearch } from "../../services/tf2/trading/items/search";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import {
	findPostPage,
	loadOwnPost,
	loadVisiblePost,
} from "../../services/tf2/trading/posts/post-store";
import {
	loadPostContext,
	presentAll,
	presentOne,
} from "../../services/tf2/trading/posts/present";
import { assertNotBanned } from "../chat/context";
import { addPostRoutes } from "./post-routes";
import {
	classifiedCreateLimit,
	idParam,
	noQuery,
	readLimit,
	steamActorOf,
	viewerOf,
	writeLimit,
} from "./shared";

const WRITE_ERRORS = [
	{ code: "OFFER_NOT_ALLOWED", status: 400 },
	{ code: "STEAM_ACCOUNT_REQUIRED", status: 403 },
];

const routes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: classifiedPageSchema,
			summary:
				"Classifieds: live buy and sell orders, latest bump first, by item",
		}),
		readLimit,
		validate("query", classifiedBrowseSchema),
		async (c) => {
			const query = c.req.valid("query");
			const search = await resolveSearch(tradingDeps(), query);
			const page = await findPostPage<Tf2ClassifiedDoc>(
				"classified",
				classifiedBrowseFilter(query, search),
				{ ...cursorWindow(query), sort: query.sort }
			);
			return c.json({
				items: await presentAll(page.items, presentClassified, viewerOf(c)),
				nextCursor: page.nextCursor,
			});
		}
	)
	.get(
		"/book",
		describe({
			response: orderBookSchema,
			summary:
				"The order book of one item: highest bids and lowest asks in keys and metal",
		}),
		readLimit,
		validate("query", orderBookQuerySchema),
		async (c) => {
			const spec = c.req.valid("query");
			// An unknown item or attributes that do not fit it answer 400, not an empty book.
			describeSpec(await tradingDeps().catalog(), spec);
			const { buys, sells } = await orderBook(spec);
			const context = await loadPostContext([...buys, ...sells], viewerOf(c));
			const book: OrderBook = {
				buys: buys.map((order) => presentClassified(order, context)),
				sells: sells.map((order) => presentClassified(order, context)),
			};
			return c.json(book);
		}
	)
	.post(
		"/",
		describe({
			errors: [
				...WRITE_ERRORS,
				{ code: "ITEM_UNAVAILABLE", status: 409 },
				{ code: "ASSET_ALREADY_ON_SALE", status: 409 },
				{ code: "LIMIT_REACHED", status: 409 },
			],
			response: classifiedCreatedSchema,
			status: 201,
			summary:
				"Post a buy or sell order priced in keys and metal; answers the counter orders it already meets",
		}),
		requireUser,
		classifiedCreateLimit,
		idempotent(),
		validate("json", classifiedInputSchema),
		async (c) => {
			assertNotBanned(c);
			// SECURITY PASS: the owner and their Steam id come from the session
			const owner = steamActorOf(c);
			const order = await createClassified(
				tradingDeps(),
				owner,
				c.req.valid("json")
			);
			const matches = await findMatches(order);
			const context = await loadPostContext([order, ...matches], owner);
			const created: ClassifiedCreated = {
				matches: matches.map((match) => presentClassified(match, context)),
				order: presentClassified(order, context),
			};
			return c.json(created, 201);
		}
	)
	.get(
		"/:id/matches",
		describe({
			response: z.array(classifiedSchema),
			summary: "The live counter orders by other traders that an order meets",
		}),
		readLimit,
		validate("param", idParam),
		validate("query", noQuery),
		async (c) => {
			const viewer = viewerOf(c);
			const order = await loadVisiblePost<Tf2ClassifiedDoc>(
				"classified",
				c.req.valid("param").id,
				viewer
			);
			return c.json(
				await presentAll(await findMatches(order), presentClassified, viewer)
			);
		}
	)
	.patch(
		"/:id",
		describe({
			errors: [...WRITE_ERRORS, { code: "POST_CLOSED", status: 409 }],
			response: classifiedSchema,
			summary: "Edit the note, price or trade link of the caller's live order",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", classifiedUpdateSchema),
		async (c) => {
			assertNotBanned(c);
			const owner = steamActorOf(c);
			const order = await loadOwnPost<Tf2ClassifiedDoc>(
				"classified",
				c.req.valid("param").id,
				owner
			);
			const updated = await updateClassified(owner, order, c.req.valid("json"));
			return c.json(await presentOne(updated, presentClassified, owner));
		}
	);

addPostRoutes(routes, {
	beforeBump: verifySellItemStillOwned,
	kind: "classified",
	pageSchema: classifiedPageSchema,
	present: presentClassified,
	schema: classifiedSchema,
});

export const classifiedRoutes = routes;
