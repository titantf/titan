// /api/market trade offers (legacy trade.php, send_offer.php, accept_offer.php,
// decline_offer.php, cancel_offer.php) and trade URLs. Mounted by ../market.ts
// under /api/market; the services run with `runEffect(c, …)`
// (lib/effect/hono.ts). Every mutation is idempotent (Idempotency-Key header).
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import {
	idResultSchema,
	OFFER_BOXES,
	offerCountsSchema,
	offerTransitionSchema,
	partnerCheckSchema,
	partnerInventorySchema,
	sendOfferSchema,
	TRADE_MESSAGE_MAX,
	tradeOfferSchema,
	tradePartnerQuerySchema,
	tradeUrlSchema,
} from "@hype/contracts/market";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { runEffect } from "../../lib/effect/hono";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	notFound,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { listSearchQ } from "../../lib/list-search-query";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { parseDollars } from "../../services/market/common";
import {
	checkPartnerEffect,
	getOrCreateSecretEffect,
	partnerInventoryEffect,
	regenerateSecretEffect,
} from "../../services/market/trade-partner";
import {
	getOfferEffect,
	listOffersEffect,
	offerCountsEffect,
} from "../../services/market/trade-views";
import {
	acceptOfferEffect,
	cancelOfferEffect,
	declineOfferEffect,
	sendOfferEffect,
} from "../../services/market/trades";
import {
	actorOf,
	buyLimit,
	idParam,
	partnerLimit,
	searchedPageOf,
	searchQuery,
	writeLimit,
} from "./shared";

export const marketTradeRoutes = new Hono<AppEnv>()
	.get(
		"/trades",
		describe({
			response: searchedPageOf(tradeOfferSchema),
			summary: "Trade offers (received / sent / history; q: message, player)",
		}),
		requireUser,
		validate(
			"query",
			cursorQuerySchema.extend({
				box: z.enum(OFFER_BOXES).default("received"),
				q: listSearchQ,
			})
		),
		async (c) => {
			const { box, cursor, limit, q } = c.req.valid("query");
			return c.json(
				await runEffect(
					c,
					listOffersEffect(currentUser(c).id, box, cursor, limit, q)
				)
			);
		}
	)
	.get(
		"/trades/counts",
		describe({
			response: offerCountsSchema,
			summary: "Pending offer counts",
		}),
		requireUser,
		async (c) =>
			c.json(await runEffect(c, offerCountsEffect(currentUser(c).id)))
	)
	.get(
		"/trades/url",
		describe({
			response: tradeUrlSchema,
			summary: "The caller's trade URL parts",
		}),
		requireUser,
		async (c) => {
			const user = currentUser(c);
			const secret = await runEffect(c, getOrCreateSecretEffect(user.id));
			return c.json({ partner: user.id, secret });
		}
	)
	.post(
		"/trades/url/regenerate",
		describe({
			response: tradeUrlSchema,
			summary: "Regenerate the trade URL secret",
		}),
		requireUser,
		rateLimit({ key: "market.trade-secret", max: 5, windowMs: 60_000 }),
		idempotent(),
		async (c) => {
			const user = currentUser(c);
			const secret = await runEffect(c, regenerateSecretEffect(user.id));
			return c.json({ partner: user.id, secret });
		}
	)
	.get(
		"/trades/partner",
		describe({
			response: partnerCheckSchema,
			summary: "Resolve a trade URL partner",
		}),
		requireUser,
		partnerLimit,
		validate("query", tradePartnerQuerySchema),
		async (c) => {
			const { partner, secret } = c.req.valid("query");
			const check = await runEffect(
				c,
				checkPartnerEffect(partner, secret, currentUser(c).id)
			);
			if (!check) {
				throw notFound("This user does not exist.");
			}
			return c.json({ partner: check.partner, status: check.status });
		}
	)
	.get(
		"/trades/partner/inventory",
		describe({
			response: partnerInventorySchema,
			summary: "A trade partner's inventory (valid trade URL required)",
		}),
		requireUser,
		partnerLimit,
		validate("query", tradePartnerQuerySchema.extend(searchQuery.shape)),
		async (c) => {
			const { partner, secret, search } = c.req.valid("query");
			return c.json(
				await runEffect(
					c,
					partnerInventoryEffect(currentUser(c).id, partner, secret, search)
				)
			);
		}
	)
	.post(
		"/trades",
		describe({
			response: idResultSchema,
			status: 201,
			summary: "Send a trade offer (credits in dollars, gems integer)",
		}),
		requireUser,
		rateLimit({ key: "market.trade-send", max: 10, windowMs: 60_000 }),
		idempotent(),
		validate("json", sendOfferSchema),
		async (c) => {
			const body = c.req.valid("json");
			const result = await runEffect(
				c,
				sendOfferEffect(
					actorOf(c),
					{
						...body,
						message: cleanText(body.message, TRADE_MESSAGE_MAX),
						myCredits: parseDollars(body.myCredits),
						theirCredits: parseDollars(body.theirCredits),
					},
					c.req.header(IDEMPOTENCY_HEADER)
				)
			);
			return c.json(result, 201);
		}
	)
	.get(
		"/trades/:id",
		describe({
			response: tradeOfferSchema,
			summary: "One trade offer (participants only)",
		}),
		requireUser,
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					getOfferEffect(currentUser(c).id, c.req.valid("param").id)
				)
			)
	)
	.post(
		"/trades/:id/accept",
		describe({
			response: offerTransitionSchema,
			summary: "Accept a trade offer (partner only)",
		}),
		requireUser,
		buyLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					acceptOfferEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	)
	.post(
		"/trades/:id/decline",
		describe({
			response: offerTransitionSchema,
			summary: "Decline a trade offer (partner only)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					declineOfferEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	)
	.post(
		"/trades/:id/cancel",
		describe({
			response: offerTransitionSchema,
			summary: "Cancel a sent trade offer (sender only)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(
				await runEffect(
					c,
					cancelOfferEffect(actorOf(c), c.req.valid("param").id)
				)
			)
	);
