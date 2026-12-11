// Metal orders for staff, mounted at /api/commerce/admin:
//
// GET  /metal-orders                 admin: orders waiting for a confirmation
// POST /metal-orders/:id/confirm     root:  credit what the order states, once
// POST /metal-orders/:id/reject { reason }   admin: close it, nothing credited
//
// Confirming creates gems or credits, exactly like "Add gems" / "Add credits"
// in ./admin.ts, so it has their rule: root. Rejecting moves no balance and
// follows the order queue: admin, with a reason for the log and the player.
import { staffReasonSchema } from "@hype/contracts/admin";
import type { MetalQueueRow } from "@hype/contracts/exchange-hub";
import { hubIdSchema } from "@hype/contracts/exchange-hub";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	confirmMetalOrder,
	metalQueue,
	rejectMetalOrder,
} from "../../services/commerce/metal-orders";
import { metalOrderResultSchema } from "./hub";

const idParam = z.object({ id: hubIdSchema });
const notWaiting = [{ code: "NO_WAITING_ORDER", status: 404 }];

export const metalAdminRoutes = new Hono<AppEnv>()
	.get(
		"/metal-orders",
		describe({
			response: z.object({
				items: z.array(
					metalOrderResultSchema.shape.order.extend({
						user: z.object({
							avatar: z.string(),
							id: z.string(),
							name: z.string(),
							steamId: z.string(),
							tradeUrl: z.string(),
						}),
					})
				),
			}),
			summary: "Metal orders waiting for staff to confirm the Steam trade",
			tags: ["commerce"],
		}),
		requireRole("admin"),
		async (c) => {
			const items: MetalQueueRow[] = await metalQueue();
			return c.json({ items });
		}
	)
	.post(
		"/metal-orders/:id/confirm",
		describe({
			errors: notWaiting,
			response: metalOrderResultSchema.extend({ balance: z.number() }),
			summary:
				"Confirm a metal order: credits the gems or credits it states, once (root)",
			tags: ["commerce"],
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await confirmMetalOrder(c.req.valid("param").id, staffActorOf(c)))
	)
	.post(
		"/metal-orders/:id/reject",
		describe({
			errors: notWaiting,
			response: metalOrderResultSchema,
			summary: "Reject a metal order with a reason (nothing is credited)",
			tags: ["commerce"],
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await rejectMetalOrder(
					c.req.valid("param").id,
					c.req.valid("json").reason,
					staffActorOf(c)
				)
			)
	);
