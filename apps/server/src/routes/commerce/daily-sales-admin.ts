// Staff side of the shop's daily deals, mounted at
// /api/commerce/admin/daily-sales (root, like an item's own sale). Every write
// answers with the whole editor view (GET /).
//
// GET    /                    settings, plans, today and the last 7 days
// PUT    /settings            count, discounts, left out items, on or off
// POST   /reroll              replace today's deals with new ones
// PUT    /plans/:day { pins, skips }   pins and skips of one day
// GET    /items?q=            item search (can it be a deal)
import {
	dailySaleDayParamSchema,
	dailySaleItemSearchSchema,
	dailySalePlanInputSchema,
	dailySaleSettingsSaveSchema,
	dailySalesAdminSchema,
} from "@hype/contracts/daily-sales";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	getDailySalesAdmin,
	putSalePlan,
	rerollDailySales,
	searchSaleItems,
	updateDailySaleSettings,
} from "../../services/commerce/daily-sales-admin";

const TAGS = ["commerce"];

export const dailySalesAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("root"))
	.get(
		"/",
		describe({
			response: dailySalesAdminSchema,
			summary: "Daily shop deals: settings, plans, today, history",
			tags: TAGS,
		}),
		async (c) => c.json(await getDailySalesAdmin())
	)
	.put(
		"/settings",
		describe({
			errors: [
				{ code: "UNKNOWN_CATEGORY", status: 400 },
				{ code: "CHANGED_MEANWHILE", status: 409 },
			],
			response: dailySalesAdminSchema,
			summary: "Change the daily shop deals or turn them off",
			tags: TAGS,
		}),
		idempotent(),
		validate("json", dailySaleSettingsSaveSchema),
		async (c) =>
			c.json(
				await updateDailySaleSettings(staffActorOf(c), c.req.valid("json"))
			)
	)
	.post(
		"/reroll",
		describe({
			errors: [{ code: "DAILY_SALES_OFF", status: 409 }],
			response: dailySalesAdminSchema,
			summary: "Replace today's shop deals with new ones",
			tags: TAGS,
		}),
		idempotent(),
		async (c) => c.json(await rerollDailySales(staffActorOf(c)))
	)
	.put(
		"/plans/:day",
		describe({
			errors: [
				{ code: "PLAN_DAY_OUT_OF_RANGE", status: 400 },
				{ code: "PIN_AND_SKIP", status: 400 },
				{ code: "NOT_PINNABLE", status: 400 },
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "CHANGED_MEANWHILE", status: 409 },
			],
			response: dailySalesAdminSchema,
			summary: "Pin or skip items on one day of the daily shop deals",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", dailySaleDayParamSchema),
		validate("json", dailySalePlanInputSchema),
		async (c) =>
			c.json(
				await putSalePlan(
					staffActorOf(c),
					c.req.valid("param").day,
					c.req.valid("json")
				)
			)
	)
	.get(
		"/items",
		describe({
			response: dailySaleItemSearchSchema,
			summary: "Items staff may pin as a daily shop deal",
			tags: TAGS,
		}),
		validate("query", z.object({ q: z.string().max(100).default("") })),
		async (c) => c.json(await searchSaleItems(c.req.valid("query").q))
	);
