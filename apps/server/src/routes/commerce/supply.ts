// Supply Store (player side): the offers page, buying an offer, the buyer's
// orders and cancelling one. The buy and the cancel are idempotent on the
// Idempotency-Key header (the buy's key is also its purchase request id).
//
// GET  /supply                      offers on sale / opening / just closed
// GET  /supply?limited=1            limited offers on sale (Marketplace shelf)
// GET  /supply/orders               the signed-in buyer's orders
// POST /supply/offers/:id/buy       { currency, price, recipientId? }
// POST /supply/orders/:id/cancel    full refund while the order is queued
import {
	type SupplyBuyResult,
	type SupplyCancelResult,
	type SupplyOrders,
	type SupplyPage,
	supplyBuyRequestSchema,
	supplyBuyResultSchema,
	supplyCancelResultSchema,
	supplyOrdersSchema,
	supplyPageSchema,
} from "@hype/contracts/supply";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { needsSteamSignIn } from "../../lib/in-game/session";
import { describe } from "../../lib/route-meta";
import { supplyPage } from "../../services/commerce/supply/offers";
import {
	buySupplyOffer,
	cancelSupplyOrder,
	listMyOrders,
} from "../../services/commerce/supply/orders";
import { purchaseLimit, requestKey } from "./common";

const TAGS = ["commerce"];
const idParam = z.object({ id: objectId });
const cancelLimit = rateLimit({
	key: "commerce.supply.cancel",
	max: 30,
	windowMs: 60_000,
});

export const supplyRoutes = new Hono<AppEnv>()
	.get(
		"/supply",
		describe({
			response: supplyPageSchema,
			summary:
				"Supply Store offers and, when signed in, the viewer's deliveries on the way",
			tags: TAGS,
		}),
		validate("query", z.object({ limited: z.enum(["1"]).optional() })),
		async (c) => {
			const body: SupplyPage = await supplyPage(
				c.get("user")?.id ?? null,
				new Date(),
				{ limitedOnly: c.req.valid("query").limited === "1" }
			);
			return c.json(body);
		}
	)
	.get(
		"/supply/orders",
		describe({
			response: supplyOrdersSchema,
			summary: "The signed-in player's supply orders, newest first",
			tags: TAGS,
		}),
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) => {
			const body: SupplyOrders = await listMyOrders(
				currentUser(c).id,
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.post(
		"/supply/offers/:id/buy",
		describe({
			errors: [
				{ code: "SOLD_OUT", status: 409 },
				{ code: "SALE_ENDED", status: 409 },
				{ code: "NOT_ON_SALE_YET", status: 409 },
				{ code: "PRICE_CHANGED", status: 409 },
				{ code: "LIMIT_REACHED", status: 409 },
				{ code: "INSUFFICIENT_FUNDS", status: 400 },
			],
			response: supplyBuyResultSchema,
			summary:
				"Order a supply offer: charged at once, delivered at its delivery time",
			tags: TAGS,
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", supplyBuyRequestSchema),
		async (c) => {
			const order = c.req.valid("json");
			// A gift needs the normal Steam sign-in; your own order does not (#1561).
			needsSteamSignIn(c, Boolean(order.recipientId));
			const body: SupplyBuyResult = await buySupplyOffer(
				currentUser(c).id,
				c.req.valid("param").id,
				order,
				requestKey(c)
			);
			return c.json(body);
		}
	)
	.post(
		"/supply/orders/:id/cancel",
		describe({
			errors: [{ code: "ORDER_NOT_CANCELLABLE", status: 409 }],
			response: supplyCancelResultSchema,
			summary: "Cancel a queued supply order for a full refund",
			tags: TAGS,
		}),
		requireUser,
		cancelLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			const body: SupplyCancelResult = await cancelSupplyOrder(
				currentUser(c).id,
				c.req.valid("param").id
			);
			return c.json(body);
		}
	);
