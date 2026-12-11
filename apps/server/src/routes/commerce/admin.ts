// Commerce staff tools (edit.php, orders.php, update_order.php,
// external/admin/orders.php, external/admin/_order_update.php).
// Money-creating grants are root-only (legacy "master"); the order queue is admin.

import {
	adminCreditsRequestSchema,
	centsSchema,
} from "@hype/contracts/commerce";
import type { ExchangeOrderType } from "@hype/db";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { currentUser, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import { logStaffAction } from "../../services/admin/logs";
import {
	createCoupon,
	parseCouponReward,
} from "../../services/commerce/coupons";
import {
	CommerceError,
	isDuplicateKey,
	wrapError,
} from "../../services/commerce/errors";
import { getStock } from "../../services/commerce/exchange";
import {
	adminAddCredits,
	adminAddGems,
	adminQueue,
	adminUserOrders,
	previewOrders,
	processOrders,
	QUEUE_TYPES,
	setStock,
} from "../../services/commerce/exchange-admin";
import { grantPlus } from "../../services/commerce/plus";
import { getProfileBySteamInput } from "../../services/commerce/users";
import { couponAdminRoutes } from "./admin-coupons";
import { metalAdminRoutes } from "./admin-metal";
import { requestKey } from "./common";
import { subscriberRoutes } from "./subscribers";

const steamInput = z.string().trim().min(1).max(64);
const objectIdStr = z.string().regex(/^[a-f0-9]{24}$/iu, "Invalid id");
/** Structured coupon reward in minor units: gems, months of Plus, credits in cents. */
const rewardSchema = z.union([
	z.object({
		amount: z.number().int().positive().max(100_000_000),
		type: z.enum(["gems", "plus"]),
	}),
	z.object({ amount: centsSchema, type: z.literal("credits") }),
]);

export const commerceAdminRoutes = new Hono<AppEnv>()
	/**
	 * GET /admin/players/resolve?steamId= — admin+: who a typed Steam ID (any
	 * format) belongs to, so grant forms can confirm the recipient by name.
	 */
	.get(
		"/players/resolve",
		requireRole("admin"),
		validate("query", z.object({ steamId: z.string().trim().min(1).max(64) })),
		async (c) => {
			const p = await getProfileBySteamInput(c.req.valid("query").steamId);
			return c.json({
				avatar: p.avatar ?? "",
				id: String(p.userId),
				name: p.name ?? "",
				steamId: p.steamId,
			});
		}
	)
	/* --------------------------- edit.php (root) -------------------------- */
	/** POST /admin/plus { steamId, months, amountCents, currency } — New Titan Plus Subscriber. */
	.post(
		"/plus",
		requireRole("root"),
		idempotent(),
		validate(
			"json",
			z.object({
				/** What the supporter paid, in cents of `currency` (0 = free grant). */
				amountCents: z.number().int().min(0).max(10_000_000),
				currency: z.enum(["SGD", "USD"]).default("SGD"),
				months: z.number().int().min(1).max(1200),
				steamId: steamInput,
			})
		),
		async (c) => {
			const b = c.req.valid("json");
			const target = await getProfileBySteamInput(b.steamId);
			const result = await grantPlus({
				amountCents: b.amountCents,
				currency: b.currency,
				grantedBy: staffActorOf(c),
				months: b.months,
				target,
			});
			return c.json({
				...result,
				user: { id: String(target.userId), name: target.name },
			});
		}
	)
	/** POST /admin/gems { steamId, amount, giveaway? } — Add Gems / Giveaway Gems. */
	.post(
		"/gems",
		requireRole("root"),
		idempotent(),
		validate(
			"json",
			z.object({
				amount: z.number().int().positive().max(100_000_000),
				giveaway: z.boolean().default(false),
				steamId: steamInput,
			})
		),
		async (c) => {
			const b = c.req.valid("json");
			const target = await getProfileBySteamInput(b.steamId);
			return c.json(
				await adminAddGems(
					target,
					b.amount,
					b.giveaway,
					staffActorOf(c),
					requestKey(c)
				)
			);
		}
	)
	/**
	 * POST /admin/credits { steamId, amountCents } — Add Credits ("Buy Credits"
	 * order + notification). Integer cents, like /api/admin/users/:id/balance.
	 */
	.post(
		"/credits",
		requireRole("root"),
		idempotent(),
		validate("json", adminCreditsRequestSchema),
		async (c) => {
			const b = c.req.valid("json");
			const target = await getProfileBySteamInput(b.steamId);
			return c.json(
				await adminAddCredits(
					target,
					b.amountCents,
					staffActorOf(c),
					requestKey(c)
				)
			);
		}
	)
	/**
	 * GET /admin/coupons (list, search), PUT /admin/coupons/:id/disabled and
	 * PATCH /admin/coupons/:id live in ./admin-coupons.ts; the metal order
	 * queue (GET /admin/metal-orders, confirm, reject) in ./admin-metal.ts.
	 */
	.route("/", couponAdminRoutes)
	.route("/", metalAdminRoutes)
	/**
	 * POST /admin/coupons { code, validSeconds, reward | rewardText, uses, comments }
	 * — Add Promo Code (reward as legacy text "400 Gems" / "$1000" / "3 Month(s) Titan Plus"
	 * or structured).
	 */
	.post(
		"/coupons",
		describe({ status: 201 }),
		requireRole("root"),
		idempotent(),
		validate(
			"json",
			z.object({
				code: z
					.string()
					.trim()
					.min(3)
					.max(64)
					.regex(/^[\w-]+$/u, "Letters, digits, - and _ only"),
				comments: z.string().trim().max(200).default(""),
				reward: rewardSchema.optional(),
				rewardText: z.string().trim().max(64).optional(),
				uses: z.number().int().min(0).max(1_000_000).default(0),
				validSeconds: z
					.number()
					.int()
					.min(0)
					.max(10 * 365 * 86_400)
					.default(0),
			})
		),
		async (c) => {
			const b = c.req.valid("json");
			const reward =
				b.reward ?? (b.rewardText ? parseCouponReward(b.rewardText) : null);
			if (!reward) {
				throw new CommerceError(
					400,
					"INVALID_REWARD",
					"Reward must look like '400 Gems', '$1000' or '3 Month(s) Titan Plus'"
				);
			}
			try {
				const doc = await createCoupon({
					code: b.code,
					comments: b.comments,
					createdById: currentUser(c).id,
					reward,
					uses: b.uses,
					validSeconds: b.validSeconds,
				});
				await logStaffAction(
					staffActorOf(c),
					`created coupon "${b.code}" (${reward.type} ${reward.amount}, ${b.uses === 0 ? "unlimited" : b.uses} uses)`
				);
				return c.json({ id: String(doc?._id) }, 201);
			} catch (error) {
				if (isDuplicateKey(error)) {
					throw wrapError(error, 409, "COUPON_EXISTS", "Coupon already exists");
				}
				throw error;
			}
		}
	)
	/* ---------------------------- stock (admin) --------------------------- */
	.get("/stock", requireRole("admin"), async (c) => c.json(await getStock()))
	/** PUT /admin/stock { type, priceCents?, quantity? } */
	.put(
		"/stock",
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({
				priceCents: z.number().int().min(0).max(1_000_000).optional(),
				quantity: z.number().int().min(0).max(10_000_000).optional(),
				type: z.enum(["key", "refined"]),
			})
		),
		async (c) => {
			const { type, ...patch } = c.req.valid("json");
			return c.json(await setStock(type, patch, staffActorOf(c)));
		}
	)
	/* ------------------------ order queue (admin) ------------------------- */
	/** GET /admin/orders — pending/failed delivery orders grouped per user. */
	.get("/orders", requireRole("admin"), async (c) =>
		c.json({ items: await adminQueue() })
	)
	/** GET /admin/orders/users/:userId — all orders of one user + gems balance. */
	.get(
		"/orders/users/:userId",
		requireRole("admin"),
		validate("param", z.object({ userId: objectIdStr })),
		async (c) => c.json(await adminUserOrders(c.req.valid("param").userId))
	)
	/**
	 * GET /admin/orders/preview?action&userId&type | orderId — what an order
	 * action would touch (count, gems refunded) for the confirm dialog.
	 */
	.get(
		"/orders/preview",
		requireRole("admin"),
		validate(
			"query",
			z.object({
				action: z.enum(["deliver", "fail", "refund"]),
				orderId: objectIdStr.optional(),
				type: z
					.enum(QUEUE_TYPES as [ExchangeOrderType, ...ExchangeOrderType[]])
					.optional(),
				userId: objectIdStr.optional(),
			})
		),
		async (c) => {
			const { action, ...target } = c.req.valid("query");
			return c.json(await previewOrders(action, target));
		}
	)
	/**
	 * POST /admin/orders/:action { userId, type? } | { orderId } — deliver /
	 * fail / refund. A queue row sends its `type`, so only that row's orders
	 * change (without it: every queued order of the user, legacy behaviour).
	 */
	.post(
		"/orders/:action",
		requireRole("admin"),
		idempotent(),
		validate(
			"param",
			z.object({ action: z.enum(["deliver", "fail", "refund"]) })
		),
		validate(
			"json",
			z.union([
				z.object({ orderId: objectIdStr }),
				z.object({
					type: z
						.enum(QUEUE_TYPES as [ExchangeOrderType, ...ExchangeOrderType[]])
						.optional(),
					userId: objectIdStr,
				}),
			])
		),
		async (c) =>
			c.json(
				await processOrders(
					c.req.valid("param").action,
					c.req.valid("json"),
					staffActorOf(c)
				)
			)
	)
	/* ------------------- Titan Plus subscribers (admin) ------------------- */
	.route("/", subscriberRoutes);
