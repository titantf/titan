// Gems, credits and Titan+ for TF2 keys or Refined Metal, through the Steam
// trade bot. Mounted at /api/tradebot by ./index.ts.
//
//   user   GET  /config                 public prices, plans and exchange rates
//          GET  /orders/current         my open (or just-closed) order
//          POST /orders                 { give, amount, want } or { months }, way? + Idempotency-Key header (503 while staff pause new orders: `botOrders` in /admin/flags)
//          POST /orders/:id/{cancel,offer,self}  offer = the bot sends me one, self = I send the items (./tradebot-order-offers.ts)
//          GET  /donations              what I gave to the bot
//          GET  /trade-hold             my Steam trade hold (./tradebot-trades.ts)
//   public GET  /farm-target            may the bot's account stand on the Idle server now (./tradebot-farm-target.ts)
//   bot    (signed, see services/tradebot/auth.ts; 503 while TRADEBOT_ENABLED is off — the kill switch)
//          GET  /bot/orders/match?partner=&code=
//          POST /bot/orders/claim       { orderId, tradeOfferId, partner }
//          POST /bot/orders/release     { orderId, tradeOfferId, reason }
//          POST /bot/fulfil             { orderId, tradeOfferId, item, assetIds: [new assetId], receivedAt, tradeId, tradeStatus: 3, offerState?: 3 }
//          POST /bot/declined           { tradeOfferId, partner, reason, code?, orderId?, state? }
//          GET  /bot/offers/:tradeOfferId
//          GET  /bot/orders/unfulfilled
//          POST /bot/heartbeat{,/release}  { instanceId, healthy, paused, inventoryKeys, orderOffers } (single-instance lease)
//          POST /bot/stock              { items: [{ assetId, name }] } everything the bot can offer now
//          /bot/order-offers/* (./tradebot-order-offers.ts), /bot/donations/*, /bot/payouts/*, /admin/payouts/* (./tradebot-donations.ts, ./tradebot-payouts.ts)
//          GET  /bot/payments/verify    payments and donations due for a trade-status re-check
//          POST /bot/payments/verify    { tradeOfferId, tradeStatus, offerState? } (rollback or reversed offer → reversal)
//          POST /bot/trades/escrow, GET /admin/trades (./tradebot-trades.ts)
//   admin  GET  /admin/orders, GET /admin/payments (queries: ./tradebot-admin-queries.ts), GET /admin/donations,
//          POST /admin/orders/:id/{fulfil,fail}, POST /admin/payments/:id/refund, POST /admin/expire
import {
	BOT_ITEMS,
	botDonationsSchema,
	botOrderRequestSchema,
} from "@hype/contracts/bot-exchange";
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import {
	type AppEnv,
	currentUser,
	getClientIp,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { truncateIp } from "../lib/logging";
import { describe, documentAuth } from "../lib/route-meta";
import {
	adminListOrders,
	adminListPayments,
} from "../services/tradebot/admin-lists";
import { botAuth, mongoNonceStore } from "../services/tradebot/auth";
import {
	claimOrder,
	getOfferRecord,
	listUnfulfilled,
	matchOrder,
	recordDecline,
	releaseOrder,
} from "../services/tradebot/bot-orders";
import { recordHeartbeat, releaseLease } from "../services/tradebot/bot-status";
import { isOrderCode } from "../services/tradebot/code";
import { botApiSecrets, liveTradebotConfig } from "../services/tradebot/config";
import { listDonations } from "../services/tradebot/donations";
import { fulfilOrder } from "../services/tradebot/fulfil";
import {
	cancelOrder,
	createOrder,
	expireStaleOrders,
	getCurrentOrder,
} from "../services/tradebot/orders";
import { listPaymentsToVerify } from "../services/tradebot/payments-verify";
import {
	adminFailOrder,
	adminFlagRefund,
	adminFulfil,
	recordTradeVerification,
} from "../services/tradebot/refunds";
import { siteConfig } from "../services/tradebot/site-config";
import { adminOrdersQuery, adminPaymentsQuery } from "./tradebot-admin-queries";
import { adminDonationRoutes, botDonationRoutes } from "./tradebot-donations";
import { farmTargetRoutes } from "./tradebot-farm-target";
import { botOrderOfferRoutes, orderOfferRoutes } from "./tradebot-order-offers";
import { adminPayoutRoutes, botPayoutRoutes } from "./tradebot-payouts";
import { botStockRoutes } from "./tradebot-stock";
import {
	adminTradeRoutes,
	botTradeRoutes,
	tradeHoldRoutes,
} from "./tradebot-trades";

const config = liveTradebotConfig(ENV);

/* -------------------------------- schemas --------------------------------- */

const steamId64 = z.string().refine(isSteamId64, "Invalid SteamID64");
const tradeOfferId = z.string().regex(/^\d{1,20}$/, "Invalid trade offer id");
const reasonCode = z.string().regex(/^[A-Z_]{2,40}$/, "Invalid reason");
const idParam = z.object({ id: objectId });
const assetId = z.string().regex(/^\d{1,20}$/, "Invalid asset id");
const instanceId = z.string().regex(/^[a-f0-9]{16,64}$/, "Invalid instance id");

/* --------------------------------- router --------------------------------- */

export const tradebotRoutes = new Hono<AppEnv>();

tradebotRoutes.get("/config", async (c) => c.json(await siteConfig(config)));

tradebotRoutes.get("/orders/current", requireUser, async (c) =>
	c.json({ order: await getCurrentOrder(currentUser(c).id, config) })
);

tradebotRoutes.post(
	"/orders",
	describe({
		description:
			"201 with a new order; 200 with the caller's existing open order (the stored `idempotencyKey` is the second guard behind `Idempotency-Key`).",
		errors: [
			{ code: "TRADE_URL_REQUIRED", status: 400 },
			{ code: "BOT_ORDERS_PAUSED", status: 503 },
		],
		status: 201,
		summary: "Start an order paid with TF2 keys or Refined Metal",
	}),
	requireUser,
	rateLimit({ key: "tradebot.order", max: 10, windowMs: 15 * 60_000 }),
	idempotent(),
	validate("json", botOrderRequestSchema),
	async (c) => {
		// Validated by `idempotent()`; the second guard on the order (findReplay).
		const key = c.req.header("idempotency-key");
		const user = currentUser(c);
		const result = await createOrder(
			user.id,
			{ ...c.req.valid("json"), idempotencyKey: key },
			config
		);
		c.get("log").set({
			tradebot: {
				action: "order.create",
				created: result.created,
				give: result.order.give,
				itemCount: result.order.itemCount,
				orderId: result.order.id,
				product: result.order.product,
				way: result.order.botOffer ? "bot" : "self",
			},
		});
		return c.json(result, result.created ? 201 : 200);
	}
);

tradebotRoutes.post(
	"/orders/:id/cancel",
	requireUser,
	idempotent(),
	validate("param", idParam),
	async (c) =>
		c.json({
			order: await cancelOrder(
				currentUser(c).id,
				c.req.valid("param").id,
				config
			),
		})
);

tradebotRoutes.route("/", orderOfferRoutes(config));

tradebotRoutes.get(
	"/donations",
	describe({
		response: botDonationsSchema,
		summary: "My items given to the trade bot",
		tags: ["tradebot"],
	}),
	requireUser,
	async (c) => c.json(await listDonations(currentUser(c).id))
);

tradebotRoutes.route("/trade-hold", tradeHoldRoutes(config));

tradebotRoutes.route("/farm-target", farmTargetRoutes(config));

/* ----------------------------------- bot ---------------------------------- */

const bot = new Hono<AppEnv>();

/** The two requests that name up to thousands of items. */
const LONG_LISTS = /\/bot\/(?:stock|donations\/decide)$/;

bot.use(
	"*",
	documentAuth({ role: "tradebot", schemes: ["bearer"] }),
	botAuth({
		maxBodyBytes: (path) => (LONG_LISTS.test(path) ? 1024 * 1024 : 64 * 1024),
		nonces: mongoNonceStore,
		onReject: (c, code) => {
			c.get("log")?.set({
				tradebot: {
					action: "bot.auth.reject",
					code,
					// Truncated (/24, /48): enough to spot a misconfigured host.
					ipPrefix: truncateIp(getClientIp(c)),
				},
			});
			c.get("log")?.setLevel("warn");
		},
		// TRADEBOT_ENABLED=false turns the whole bot API off (503), secrets or not.
		secrets: () => botApiSecrets(config),
	})
);

bot.get(
	"/orders/match",
	validate("query", z.object({ code: z.string(), partner: steamId64 })),
	async (c) => {
		const { code, partner } = c.req.valid("query");
		const result = isOrderCode(code)
			? await matchOrder(partner, code)
			: ({ ok: false, reason: "ORDER_NOT_FOUND" } as const);
		return c.json(result);
	}
);

bot.post(
	"/orders/claim",
	validate(
		"json",
		z.object({ orderId: objectId, partner: steamId64, tradeOfferId })
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await claimOrder(input);
		c.get("log").set({ tradebot: { action: "bot.claim", ...input } });
		return c.json(result);
	}
);

bot.post(
	"/orders/release",
	validate(
		"json",
		z.object({ orderId: objectId, reason: reasonCode, tradeOfferId })
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await releaseOrder(input);
		c.get("log").set({ tradebot: { action: "bot.release", ...input } });
		return c.json(result);
	}
);

bot.post(
	"/fulfil",
	validate(
		"json",
		z.object({
			assetIds: z.array(assetId).min(1).max(1000),
			item: z.enum(BOT_ITEMS),
			// Only an Accepted offer (ETradeOfferState 3) with a Complete
			// exchange (ETradeStatus 3) pays an order (#1253).
			offerState: z.literal(3).optional(),
			orderId: objectId,
			receivedAt: isoDateTimeSchema,
			tradeId: z.string().regex(/^\d{1,20}$/, "Invalid trade id"),
			tradeOfferId,
			tradeStatus: z.literal(3),
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await fulfilOrder(
			{
				assetIds: input.assetIds,
				item: input.item,
				offerState: input.offerState,
				orderId: input.orderId,
				receivedAt: input.receivedAt,
				source: "bot",
				tradeId: input.tradeId,
				tradeOfferId: input.tradeOfferId,
				tradeStatus: input.tradeStatus,
			},
			config
		);
		c.get("log").set({
			tradebot: {
				action: "bot.fulfil",
				duplicate: result.duplicate,
				item: input.item,
				items: input.assetIds.length,
				orderId: input.orderId,
				tradeOfferId: input.tradeOfferId,
				userId: result.payment.userId,
			},
		});
		return c.json(result);
	}
);

bot.post(
	"/declined",
	validate(
		"json",
		z.object({
			code: z.string().max(32).optional(),
			itemsToGive: z.number().int().min(0).max(10_000).optional(),
			itemsToReceive: z.number().int().min(0).max(10_000).optional(),
			orderId: objectId.optional(),
			partner: steamId64,
			reason: reasonCode,
			state: z.enum(["declined", "held"]).optional(),
			tradeOfferId,
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		c.get("log").set({
			tradebot: {
				action: `bot.${input.state ?? "declined"}`,
				orderId: input.orderId,
				partner: input.partner,
				reason: input.reason,
				tradeOfferId: input.tradeOfferId,
			},
		});
		return c.json(await recordDecline(input));
	}
);

bot.get(
	"/offers/:tradeOfferId",
	validate("param", z.object({ tradeOfferId })),
	async (c) =>
		c.json({
			offer: await getOfferRecord(c.req.valid("param").tradeOfferId),
		})
);

bot.get("/orders/unfulfilled", async (c) =>
	c.json({ orders: await listUnfulfilled() })
);

bot.post(
	"/heartbeat",
	validate(
		"json",
		z.object({
			healthy: z.boolean(),
			instanceId,
			inventoryKeys: z.number().int().min(0).max(1_000_000).nullable(),
			orderOffers: z.boolean().optional(),
			paused: z.boolean(),
		})
	),
	async (c) => c.json(await recordHeartbeat(c.req.valid("json")))
);

bot.post(
	"/heartbeat/release",
	validate("json", z.object({ instanceId })),
	async (c) => {
		await releaseLease(c.req.valid("json").instanceId);
		return c.json({ released: true });
	}
);

bot.get("/payments/verify", async (c) =>
	c.json({ payments: await listPaymentsToVerify() })
);

bot.post(
	"/payments/verify",
	validate(
		"json",
		z.object({
			offerState: z.number().int().min(0).max(64).optional(),
			tradeOfferId,
			tradeStatus: z.number().int().min(0).max(64),
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await recordTradeVerification(input);
		c.get("log").set({
			tradebot: { action: "bot.verify", ...input, ...result },
		});
		if (result.reversed) {
			c.get("log").setLevel("warn");
		}
		return c.json(result);
	}
);

bot.route("/donations", botDonationRoutes);
bot.route("/order-offers", botOrderOfferRoutes(config));
bot.route("/payouts", botPayoutRoutes(config));
bot.route("/stock", botStockRoutes);
bot.route("/trades", botTradeRoutes);
tradebotRoutes.route("/bot", bot);

/* ---------------------------------- admin --------------------------------- */

const admin = new Hono<AppEnv>();
admin.use("*", requireRole("admin"));

admin.get("/orders", validate("query", adminOrdersQuery), async (c) =>
	c.json(await adminListOrders(c.req.valid("query"), config))
);

admin.get("/payments", validate("query", adminPaymentsQuery), async (c) =>
	c.json(await adminListPayments(c.req.valid("query")))
);

admin.post(
	"/orders/:id/fulfil",
	idempotent(),
	validate("param", idParam),
	validate(
		"json",
		z.object({
			assetIds: z.array(assetId).max(1000).optional(),
			note: z.string().trim().min(3).max(500),
			tradeOfferId: tradeOfferId.optional(),
		})
	),
	async (c) => {
		const { id } = c.req.valid("param");
		const user = currentUser(c);
		const result = await adminFulfil(id, user.id, c.req.valid("json"), config);
		c.get("log").set({
			tradebot: { action: "admin.fulfil", adminId: user.id, orderId: id },
		});
		return c.json(result);
	}
);

admin.post(
	"/orders/:id/fail",
	idempotent(),
	validate("param", idParam),
	validate("json", z.object({ note: z.string().trim().min(3).max(500) })),
	async (c) => {
		const { id } = c.req.valid("param");
		const user = currentUser(c);
		const order = await adminFailOrder(
			id,
			user.id,
			c.req.valid("json").note,
			config
		);
		c.get("log").set({
			tradebot: { action: "admin.fail", adminId: user.id, orderId: id },
		});
		return c.json({ order });
	}
);

admin.post(
	"/payments/:id/refund",
	idempotent(),
	validate("param", idParam),
	validate(
		"json",
		z.object({
			note: z.string().trim().min(3).max(500),
			revokePlus: z.boolean().default(false),
		})
	),
	async (c) => {
		const { id } = c.req.valid("param");
		const user = currentUser(c);
		const payment = await adminFlagRefund(id, user.id, c.req.valid("json"));
		c.get("log").set({
			tradebot: { action: "admin.refund", adminId: user.id, paymentId: id },
		});
		return c.json({ payment });
	}
);

admin.post("/expire", idempotent(), async (c) =>
	c.json({ expired: await expireStaleOrders() })
);

admin.route("/donations", adminDonationRoutes);
admin.route("/payouts", adminPayoutRoutes(config));
admin.route("/trades", adminTradeRoutes);
tradebotRoutes.route("/admin", admin);
