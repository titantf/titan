// Staff side of the shop's bundles (#314), mounted at
// /api/commerce/admin/bundles (root, like an item's price). Every write
// answers with the whole list (GET /).
//
// GET    /            every bundle, also those that are off
// POST   /            make one
// PUT    /:id         change one, or switch it on or off
// GET    /items?q=    items a bundle can hold
import {
	adminBundlesSchema,
	bundleEditSchema,
	bundleInputSchema,
	bundleItemSearchSchema,
} from "@hype/contracts/shop-bundles";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe, type RouteError } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	createBundle,
	listAdminBundles,
	searchBundleItems,
	updateBundle,
} from "../../services/commerce/bundles-admin";

const TAGS = ["commerce"];

/** What is wrong with the bundle staff sent. */
const INPUT_ERRORS: RouteError[] = [
	{ code: "BUNDLE_TOO_BIG", status: 400 },
	{ code: "DUPLICATE_ITEM", status: 400 },
	{ code: "NO_SAVING", status: 400 },
	{ code: "NOT_PURCHASABLE", status: 400 },
	{ code: "ONE_LOOK", status: 400 },
	{ code: "ITEM_NOT_FOUND", status: 404 },
];

const idParam = z.object({ id: z.string().regex(/^[a-f0-9]{24}$/iu) });

export const bundlesAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("root"))
	.get(
		"/",
		describe({
			response: adminBundlesSchema,
			summary: "Every shop bundle, also those that are off",
			tags: TAGS,
		}),
		async (c) => c.json({ bundles: await listAdminBundles() })
	)
	.post(
		"/",
		describe({
			errors: [...INPUT_ERRORS, { code: "BUNDLE_EXISTS", status: 409 }],
			response: adminBundlesSchema,
			summary: "Make a shop bundle",
			tags: TAGS,
		}),
		idempotent(),
		validate("json", bundleInputSchema),
		async (c) =>
			c.json({
				bundles: await createBundle(staffActorOf(c), c.req.valid("json")),
			})
	)
	.put(
		"/:id",
		describe({
			errors: [
				...INPUT_ERRORS,
				{ code: "BUNDLE_NOT_FOUND", status: 404 },
				{ code: "CHANGED_MEANWHILE", status: 409 },
			],
			response: adminBundlesSchema,
			summary: "Change a shop bundle, or switch it on or off",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", idParam),
		validate("json", bundleEditSchema),
		async (c) =>
			c.json({
				bundles: await updateBundle(
					staffActorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				),
			})
	)
	.get(
		"/items",
		describe({
			response: bundleItemSearchSchema,
			summary: "Shop items a bundle can hold",
			tags: TAGS,
		}),
		validate("query", z.object({ q: z.string().max(100).default("") })),
		async (c) => c.json(await searchBundleItems(c.req.valid("query").q))
	);
