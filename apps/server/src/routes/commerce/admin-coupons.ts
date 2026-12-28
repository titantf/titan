// Promo / gift-card codes for staff, mounted at /api/commerce/admin next to
// the create route in ./admin.ts (which stays root only):
//
// GET   /coupons?q&state&page&limit        admin: list with search and state
// PUT   /coupons/:id/disabled { disabled, reason }   admin: switch off / on
// PATCH /coupons/:id { usesRemaining?, seenUsesRemaining?, expiresAt?, reason }   root
//
// Switching a code off can only stop redemptions, so admins may do it.
// Changing the uses left or the expiry can make a spent code pay again, so
// it has the same rule as creating a code: root. Both write a staff log row
// with the reason; an edit logs before → after.
import type { AdminCoupon } from "@hype/contracts/exchange-hub";
import {
	COUPON_STATES,
	couponDisabledSchema,
	couponEditSchema,
	couponListQuerySchema,
	hubIdSchema,
} from "@hype/contracts/exchange-hub";
import type { PageResult } from "@hype/contracts/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	editCoupon,
	searchCoupons,
	setCouponDisabled,
} from "../../services/commerce/coupons-admin";

const couponResponse = z.object({
	awayDays: z.number().int(),
	code: z.string(),
	comments: z.string(),
	createdAt: z.string().nullable(),
	disabledAt: z.string().nullable(),
	expiresAt: z.string().nullable(),
	id: z.string(),
	kind: z.string(),
	reward: z.string(),
	state: z.enum(COUPON_STATES),
	uses: z.number().int(),
	usesRemaining: z.number().int(),
	validSeconds: z.number().int(),
});
const idParam = z.object({ id: hubIdSchema });

export const couponAdminRoutes = new Hono<AppEnv>()
	/**
	 * GET /admin/coupons — codes newest first. Without a query this is the
	 * old list (`{ items }`, now with paging fields and a `state` per row).
	 */
	.get(
		"/coupons",
		requireRole("admin"),
		validate("query", couponListQuerySchema),
		async (c) => {
			const body: PageResult<AdminCoupon> = await searchCoupons(
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.put(
		"/coupons/:id/disabled",
		describe({
			errors: [{ code: "COUPON_NOT_FOUND", status: 404 }],
			response: z.object({ changed: z.boolean(), coupon: couponResponse }),
			summary: "Switch a promo code off or on (logged with the reason)",
			tags: ["commerce"],
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", couponDisabledSchema),
		async (c) => {
			const { disabled, reason } = c.req.valid("json");
			return c.json(
				await setCouponDisabled(
					c.req.valid("param").id,
					disabled,
					reason,
					staffActorOf(c)
				)
			);
		}
	)
	.patch(
		"/coupons/:id",
		describe({
			errors: [
				{ code: "COUPON_NOT_FOUND", status: 404 },
				{ code: "COUPON_UNLIMITED", status: 400 },
				{ code: "COUPON_CHANGED", status: 409 },
			],
			response: z.object({ coupon: couponResponse }),
			summary: "Change the uses left or the expiry of a promo code (root)",
			tags: ["commerce"],
		}),
		requireRole("root"),
		idempotent(),
		validate("param", idParam),
		validate("json", couponEditSchema),
		async (c) =>
			c.json(
				await editCoupon(
					c.req.valid("param").id,
					c.req.valid("json"),
					staffActorOf(c)
				)
			)
	);
