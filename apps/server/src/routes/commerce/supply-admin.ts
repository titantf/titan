// Supply Store staff tools, mounted at /api/commerce/admin/supply (admin+).
// Offers holding gift cards, Titan+ passes or EXP packs are root only to
// create, edit and restock (checked in the service, 403 ROOT_ONLY).
//
// GET   /offers?state&page&limit         offers table
// POST  /offers                          create an offer
// PATCH /offers/:id                      edit text and terms
// POST  /offers/:id/end      { reason }  end the sale now
// POST  /offers/:id/restock  { amount, reason }
// GET   /items?q=                        item search of the offer form
// GET   /orders?status&player&page&limit order queue
// POST  /orders/:id/:action  { reason }  deliver | fail | refund
import { hasRole } from "@hype/auth";
import { staffReasonSchema } from "@hype/contracts/admin";
import type {
	SupplyAdminActionResult,
	SupplyAdminOffer,
	SupplyItemSearch,
} from "@hype/contracts/supply";
import {
	SUPPLY_OFFER_STATES,
	SUPPLY_ORDER_ACTIONS,
	SUPPLY_ORDER_STATUSES,
	supplyAdminActionResultSchema,
	supplyAdminOfferSchema,
	supplyAdminOffersSchema,
	supplyAdminOrdersSchema,
	supplyItemSearchSchema,
	supplyOfferCreateSchema,
	supplyOfferUpdateSchema,
	supplyRestockSchema,
} from "@hype/contracts/supply";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppContext, AppEnv } from "../../lib/http";
import { currentUser, objectId, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import type { SupplyStaff } from "../../services/commerce/supply/offer-admin";
import {
	createOffer,
	endOffer,
	restockOffer,
	updateOffer,
} from "../../services/commerce/supply/offer-admin";
import { searchOfferItems } from "../../services/commerce/supply/offer-items";
import { listAdminOffers } from "../../services/commerce/supply/offer-list";
import {
	actOnOrder,
	listAdminOrders,
} from "../../services/commerce/supply/order-admin";

const TAGS = ["commerce"];
const idParam = z.object({ id: objectId });

const staffOf = (c: AppContext): SupplyStaff => ({
	actor: staffActorOf(c),
	isRoot: hasRole(currentUser(c).role, "root"),
});

export const supplyAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("admin"))
	.get(
		"/offers",
		describe({
			response: supplyAdminOffersSchema,
			summary: "Supply offers, optionally by state",
			tags: TAGS,
		}),
		validate(
			"query",
			pageQuerySchema.extend({
				state: z.enum(SUPPLY_OFFER_STATES).optional(),
			})
		),
		async (c) => {
			const q = c.req.valid("query");
			return c.json(await listAdminOffers({ ...parsePage(q), state: q.state }));
		}
	)
	.post(
		"/offers",
		describe({
			errors: [{ code: "ROOT_ONLY", status: 403 }],
			response: supplyAdminOfferSchema,
			status: 201,
			summary: "Create a supply offer",
			tags: TAGS,
		}),
		idempotent(),
		validate("json", supplyOfferCreateSchema),
		async (c) => {
			const body: SupplyAdminOffer = await createOffer(
				staffOf(c),
				c.req.valid("json")
			);
			return c.json(body, 201);
		}
	)
	.patch(
		"/offers/:id",
		describe({
			errors: [{ code: "ROOT_ONLY", status: 403 }],
			response: supplyAdminOfferSchema,
			summary: "Edit the text and the terms of a supply offer",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", supplyOfferUpdateSchema),
		async (c) => {
			const body: SupplyAdminOffer = await updateOffer(
				staffOf(c),
				c.req.valid("param").id,
				c.req.valid("json")
			);
			return c.json(body);
		}
	)
	.post(
		"/offers/:id/end",
		describe({
			errors: [{ code: "ALREADY_ENDED", status: 409 }],
			response: supplyAdminOfferSchema,
			summary: "End the sale of a supply offer now",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			const body: SupplyAdminOffer = await endOffer(
				staffOf(c),
				c.req.valid("param").id,
				c.req.valid("json").reason
			);
			return c.json(body);
		}
	)
	.post(
		"/offers/:id/restock",
		describe({
			errors: [
				{ code: "ROOT_ONLY", status: 403 },
				{ code: "NOT_LIMITED", status: 400 },
			],
			response: supplyAdminOfferSchema,
			summary: "Add units to a supply offer with counted stock",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", supplyRestockSchema),
		async (c) => {
			const { amount, reason } = c.req.valid("json");
			const body: SupplyAdminOffer = await restockOffer(
				staffOf(c),
				c.req.valid("param").id,
				amount,
				reason
			);
			return c.json(body);
		}
	)
	.get(
		"/items",
		describe({
			response: supplyItemSearchSchema,
			summary: "Store items a staff member may put in a supply offer",
			tags: TAGS,
		}),
		validate("query", z.object({ q: z.string().max(100).default("") })),
		async (c) => {
			const body: SupplyItemSearch = await searchOfferItems(
				c.req.valid("query").q,
				staffOf(c).isRoot
			);
			return c.json(body);
		}
	)
	.get(
		"/orders",
		describe({
			response: supplyAdminOrdersSchema,
			summary: "Supply orders, by status and player",
			tags: TAGS,
		}),
		validate(
			"query",
			pageQuerySchema.extend({
				player: z.string().trim().max(64).optional(),
				status: z.enum(SUPPLY_ORDER_STATUSES).optional(),
			})
		),
		async (c) => {
			const q = c.req.valid("query");
			return c.json(
				await listAdminOrders({
					...parsePage(q),
					player: q.player,
					status: q.status,
				})
			);
		}
	)
	.post(
		"/orders/:id/:action",
		describe({
			errors: [{ code: "ORDER_NOT_ACTIONABLE", status: 409 }],
			response: supplyAdminActionResultSchema,
			summary: "Deliver now, fail or refund a supply order",
			tags: TAGS,
		}),
		idempotent(),
		validate(
			"param",
			z.object({ action: z.enum(SUPPLY_ORDER_ACTIONS), id: objectId })
		),
		validate("json", staffReasonSchema),
		async (c) => {
			const { action, id } = c.req.valid("param");
			const body: SupplyAdminActionResult = await actOnOrder(
				action,
				id,
				staffActorOf(c),
				c.req.valid("json").reason
			);
			return c.json(body);
		}
	);
