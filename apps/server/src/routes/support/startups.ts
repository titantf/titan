// /api/support/startups — sponsored servers (order, servers, billing, invoices).
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { STARTUP_PLANS } from "@hype/db";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { rateLimit, requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	MAX_TEXT,
	STARTUP_MODIFICATION,
	STARTUP_PLAN_INFO,
	STARTUP_REGIONS,
	STARTUP_SUGGESTIONS,
} from "../../services/support/constants";
import {
	getInvoice,
	getServer,
	listMyInvoices,
	listMyServers,
	placeOrder,
	setCancellation,
} from "../../services/support/startups";
import { actorOf, line, numberParam, optionalText, text } from "./shared";

export const orderBody = z.object({
	files: text(MAX_TEXT),
	gamemode: line(100),
	plan: z.enum(STARTUP_PLANS),
	region: z.enum(STARTUP_REGIONS),
	settings: optionalText(MAX_TEXT),
	slots: z.coerce.number().int().min(1).max(32),
});

export const startupRoutes = new Hono<AppEnv>()
	/** GET /startups/meta — plans (USD + keys), regions, suggested servers, modification fee. */
	.get("/meta", (c) =>
		c.json({
			modification: STARTUP_MODIFICATION,
			plans: STARTUP_PLANS.map((p) => ({ id: p, ...STARTUP_PLAN_INFO[p] })),
			regions: STARTUP_REGIONS,
			suggestions: STARTUP_SUGGESTIONS,
		})
	)
	/**
	 * POST /startups/orders — ticket + order + first invoice. Exactly-once via the
	 * `Idempotency-Key` header: an exact retry replays the stored response, and
	 * the key is also stored on the order (unique per user) as a second guard
	 * for a takeover after a crashed worker (→ 200 with the first order).
	 */
	.post(
		"/orders",
		describe({ status: 201, summary: "Order a sponsored server" }),
		requireUser,
		rateLimit({ key: "support.startup.order", max: 5, windowMs: 60 * 60_000 }),
		idempotent(),
		validate("json", orderBody),
		async (c) => {
			const result = await placeOrder(actorOf(c), {
				...c.req.valid("json"),
				idempotencyKey: c.req.header(IDEMPOTENCY_HEADER),
			});
			return c.json(result, result.duplicate ? 200 : 201);
		}
	)
	/** GET /startups/servers — own set-up servers. */
	.get("/servers", requireUser, async (c) =>
		c.json({ items: await listMyServers(actorOf(c).userId) })
	)
	/** GET /startups/servers/:number — owner or site owner (root). */
	.get(
		"/servers/:number",
		requireUser,
		validate("param", numberParam),
		async (c) =>
			c.json(await getServer(c.req.valid("param").number, actorOf(c)))
	)
	/** POST /startups/servers/:number/cancel — active → pending_cancellation. */
	.post(
		"/servers/:number/cancel",
		requireUser,
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(
				await setCancellation(c.req.valid("param").number, actorOf(c), true)
			)
	)
	/** POST /startups/servers/:number/resume — undo a pending cancellation. */
	.post(
		"/servers/:number/resume",
		requireUser,
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(
				await setCancellation(c.req.valid("param").number, actorOf(c), false)
			)
	)
	/** GET /startups/invoices?cursor&limit — billing (own invoices, newest first) → { items, nextCursor }. */
	.get(
		"/invoices",
		requireUser,
		validate("query", cursorQuerySchema),
		async (c) =>
			c.json(await listMyInvoices(actorOf(c).userId, c.req.valid("query")))
	)
	/** GET /startups/invoices/:number — owner or site owner (root). */
	.get(
		"/invoices/:number",
		requireUser,
		validate("param", numberParam),
		async (c) =>
			c.json(await getInvoice(c.req.valid("param").number, actorOf(c)))
	);
