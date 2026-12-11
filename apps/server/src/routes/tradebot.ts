// Work package: tradebot — Titan+ paid with TF2 Mann Co. Supply Crate Keys.
// Mounted at /api/tradebot by ./index.ts.
//
//   user   GET  /config                 public price/plan config
//          GET  /orders/current         my open (or just-closed) order
//          POST /orders                 { months } + Idempotency-Key header
//          POST /orders/:id/cancel
//   bot    (Bearer token + HMAC signature + timestamp + nonce, see services/tradebot/auth.ts;
//          every route answers 503 while TRADEBOT_ENABLED is off — the kill switch)
//          GET  /bot/orders/match?partner=&code=
//          POST /bot/orders/claim       { orderId, tradeOfferId, partner }
//          POST /bot/orders/release     { orderId, tradeOfferId, reason }
//          POST /bot/fulfil             { orderId, tradeOfferId, keys: [new assetId], receivedAt, tradeId, tradeStatus: 3 }
//          POST /bot/declined           { tradeOfferId, partner, reason, code?, orderId?, state? }
//          GET  /bot/offers/:tradeOfferId
//          GET  /bot/orders/unfulfilled
//          POST /bot/heartbeat          { instanceId, healthy, paused, inventoryKeys } (single-instance lease)
//          POST /bot/heartbeat/release  { instanceId }
//          GET  /bot/payments/verify    payments due for a trade-status re-check
//          POST /bot/payments/verify    { tradeOfferId, tradeStatus } (rollback → reversal)
//   admin  GET  /admin/orders, GET /admin/payments,
//          POST /admin/orders/:id/fulfil, POST /admin/orders/:id/fail,
//          POST /admin/payments/:id/refund, POST /admin/expire
import { isoDateTimeSchema } from "@hype/contracts/dates";
import { isSteamId64 } from "@hype/db/lib/steamid";
import { Hono } from "hono";
import { z } from "zod";

import { ENV } from "../env.server";
import type { AppEnv } from "../lib/http";
import {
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
import { isOrderCode } from "../services/tradebot/code";
import {
	botApiSecrets,
	publicConfig,
	tradebotConfigFromEnv,
} from "../services/tradebot/config";
import {
	adminFailOrder,
	adminFlagRefund,
	adminFulfil,
	botOnline,
	cancelOrder,
	claimOrder,
	createOrder,
	expireStaleOrders,
	fulfilOrder,
	getCurrentOrder,
	getOfferRecord,
	listPaymentsToVerify,
	listUnfulfilled,
	matchOrder,
	recordDecline,
	recordHeartbeat,
	recordTradeVerification,
	releaseLease,
	releaseOrder,
} from "../services/tradebot/orders";

const config = tradebotConfigFromEnv(ENV);

/* -------------------------------- schemas --------------------------------- */

const steamId64 = z.string().refine(isSteamId64, "Invalid SteamID64");
const tradeOfferId = z.string().regex(/^\d{1,20}$/u, "Invalid trade offer id");
const reasonCode = z.string().regex(/^[A-Z_]{2,40}$/u, "Invalid reason");
const idParam = z.object({ id: objectId });
const assetId = z.string().regex(/^\d{1,20}$/u, "Invalid asset id");
const instanceId = z
	.string()
	.regex(/^[a-f0-9]{16,64}$/u, "Invalid instance id");

/* --------------------------------- router --------------------------------- */

export const tradebotRoutes = new Hono<AppEnv>();

tradebotRoutes.get("/config", async (c) =>
	c.json(publicConfig(config, config.enabled ? await botOnline(config) : false))
);

tradebotRoutes.get("/orders/current", requireUser, async (c) =>
	c.json({ order: await getCurrentOrder(currentUser(c).id, config) })
);

tradebotRoutes.post(
	"/orders",
	describe({
		description:
			"201 with a new order; 200 with the caller's existing open order (the stored `idempotencyKey` is the second guard behind `Idempotency-Key`).",
		status: 201,
		summary: "Start a TF2-key payment order for Titan+",
	}),
	requireUser,
	rateLimit({ key: "tradebot.order", max: 10, windowMs: 15 * 60_000 }),
	idempotent(),
	validate(
		"json",
		z.object({ months: z.number().int().min(1).max(config.maxMonths) })
	),
	async (c) => {
		// `idempotent()` validated the header; the service keeps it on the
		// order as the second guard (findReplay).
		const key = c.req.header("idempotency-key");
		const user = currentUser(c);
		const result = await createOrder(
			user.id,
			{ idempotencyKey: key, months: c.req.valid("json").months },
			config
		);
		c.get("log").set({
			tradebot: {
				action: "order.create",
				created: result.created,
				months: result.order.months,
				orderId: result.order.id,
			},
		});
		return c.json(result, result.created ? 201 : 200);
	}
);

tradebotRoutes.post(
	"/orders/:id/cancel",
	requireUser,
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

/* ----------------------------------- bot ---------------------------------- */

const bot = new Hono<AppEnv>();

bot.use(
	"*",
	documentAuth({ role: "tradebot", schemes: ["bearer"] }),
	botAuth({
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
			keys: z.array(assetId).min(1).max(1000),
			orderId: objectId,
			receivedAt: isoDateTimeSchema,
			tradeId: z.string().regex(/^\d{1,20}$/u, "Invalid trade id"),
			tradeOfferId,
			// Only a Complete exchange (ETradeStatus 3) pays an order.
			tradeStatus: z.literal(3),
		})
	),
	async (c) => {
		const input = c.req.valid("json");
		const result = await fulfilOrder(
			{
				assetIds: input.keys,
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
				keys: result.payment.keys,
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
		z.object({ tradeOfferId, tradeStatus: z.number().int().min(0).max(64) })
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

tradebotRoutes.route("/bot", bot);

/* ---------------------------------- admin --------------------------------- */

const admin = new Hono<AppEnv>();
admin.use("*", requireRole("admin"));

admin.get(
	"/orders",
	validate(
		"query",
		z.object({
			limit: z.coerce.number().int().min(1).max(100).optional(),
			page: z.coerce.number().int().min(1).optional(),
			q: z.string().trim().max(64).optional(),
			status: z
				.enum([
					"pending",
					"held",
					"accepted",
					"fulfilled",
					"expired",
					"cancelled",
					"failed",
				])
				.optional(),
			stuck: z
				.enum(["true", "false"])
				.transform((v) => v === "true")
				.optional(),
		})
	),
	async (c) => c.json(await adminListOrders(c.req.valid("query"), config))
);

admin.get(
	"/payments",
	validate(
		"query",
		z.object({
			limit: z.coerce.number().int().min(1).max(100).optional(),
			page: z.coerce.number().int().min(1).optional(),
		})
	),
	async (c) => c.json(await adminListPayments(c.req.valid("query")))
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

tradebotRoutes.route("/admin", admin);
