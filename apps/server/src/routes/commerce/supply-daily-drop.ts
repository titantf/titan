// Supply Store daily rotation for staff, mounted at
// /api/commerce/admin/supply/daily-drop (admin+). Every write answers with
// the whole editor view (GET /).
//
// GET    /                    settings, pool, plans, today and the last 7 days
// PUT    /settings            both shelves' settings
// POST   /pool { itemIds }    add items to the drop pool
// PATCH  /pool/:itemId { weight }   own weight, or null for the rarity's
// DELETE /pool/:itemId        take an item out of the pool
// PUT    /plans/:day { pins, skips }   pins and skips of one day
// GET    /items?q=            item search (can it join the pool, be a deal)
import {
	type SupplyDropAdmin,
	type SupplyDropItemSearch,
	supplyDropAdminSchema,
	supplyDropDayParamSchema,
	supplyDropItemParamSchema,
	supplyDropItemSearchSchema,
	supplyDropPlanInputSchema,
	supplyDropPoolAddSchema,
	supplyDropPoolPatchSchema,
	supplyDropSettingsSaveSchema,
} from "@hype/contracts/supply-drop";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	getDropAdmin,
	putDropPlan,
	updateDropSettings,
} from "../../services/commerce/supply/daily-drop-admin";
import {
	addToPool,
	removeFromPool,
	searchDropItems,
	setPoolWeight,
} from "../../services/commerce/supply/daily-drop-pool";

const TAGS = ["commerce"];
const notInPool = [{ code: "NOT_IN_POOL", status: 404 }];

export const supplyDailyDropRoutes = new Hono<AppEnv>()
	.use(requireRole("admin"))
	.get(
		"/",
		describe({
			response: supplyDropAdminSchema,
			summary: "Supply Store daily rotation: settings, pool, plans, history",
			tags: TAGS,
		}),
		async (c) => {
			const body: SupplyDropAdmin = await getDropAdmin();
			return c.json(body);
		}
	)
	.put(
		"/settings",
		describe({
			errors: [{ code: "CHANGED_MEANWHILE", status: 409 }],
			response: supplyDropAdminSchema,
			summary: "Change the settings of the daily drop",
			tags: TAGS,
		}),
		idempotent(),
		validate("json", supplyDropSettingsSaveSchema),
		async (c) => {
			const body: SupplyDropAdmin = await updateDropSettings(
				staffActorOf(c),
				c.req.valid("json")
			);
			return c.json(body);
		}
	)
	.post(
		"/pool",
		describe({
			errors: [
				{ code: "NOT_DROPPABLE", status: 400 },
				{ code: "POOL_FULL", status: 409 },
			],
			response: supplyDropAdminSchema,
			summary: "Add items to the daily drop pool",
			tags: TAGS,
		}),
		idempotent(),
		validate("json", supplyDropPoolAddSchema),
		async (c) => {
			await addToPool(staffActorOf(c), c.req.valid("json").itemIds);
			const body: SupplyDropAdmin = await getDropAdmin();
			return c.json(body);
		}
	)
	.patch(
		"/pool/:itemId",
		describe({
			errors: notInPool,
			response: supplyDropAdminSchema,
			summary: "Set the weight of a daily drop pool item",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", supplyDropItemParamSchema),
		validate("json", supplyDropPoolPatchSchema),
		async (c) => {
			await setPoolWeight(
				staffActorOf(c),
				c.req.valid("param").itemId,
				c.req.valid("json").weight
			);
			const body: SupplyDropAdmin = await getDropAdmin();
			return c.json(body);
		}
	)
	.delete(
		"/pool/:itemId",
		describe({
			errors: notInPool,
			response: supplyDropAdminSchema,
			summary: "Take an item out of the daily drop pool",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", supplyDropItemParamSchema),
		async (c) => {
			await removeFromPool(staffActorOf(c), c.req.valid("param").itemId);
			const body: SupplyDropAdmin = await getDropAdmin();
			return c.json(body);
		}
	)
	.put(
		"/plans/:day",
		describe({
			errors: [
				{ code: "PLAN_DAY_OUT_OF_RANGE", status: 400 },
				{ code: "NOT_PINNABLE", status: 400 },
				{ code: "ROTATION_DONE", status: 409 },
				{ code: "CHANGED_MEANWHILE", status: 409 },
			],
			response: supplyDropAdminSchema,
			summary: "Pin or skip items on one day of the daily rotation",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", supplyDropDayParamSchema),
		validate("json", supplyDropPlanInputSchema),
		async (c) => {
			const body: SupplyDropAdmin = await putDropPlan(
				staffActorOf(c),
				c.req.valid("param").day,
				c.req.valid("json")
			);
			return c.json(body);
		}
	)
	.get(
		"/items",
		describe({
			response: supplyDropItemSearchSchema,
			summary: "Items staff may add to the drop pool or pin as a deal",
			tags: TAGS,
		}),
		validate("query", z.object({ q: z.string().max(100).default("") })),
		async (c) => {
			const body: SupplyDropItemSearch = await searchDropItems(
				c.req.valid("query").q
			);
			return c.json(body);
		}
	);
