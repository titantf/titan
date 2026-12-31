// /api/me/featured-items: the items the signed-in player shows in the Featured
// Items card of their profile (#1430). Shapes and the automatic set are
// @hype/contracts/featured-items; everyone sees the card in
// GET /api/social/profiles/:steamId.
//
//   GET  /    your choice and every item you can pick            signed in
//   PUT  /    body { items: [...ids] } (none: the automatic set)  signed in
//
// Every route acts on the session's own account: no route takes a user id.

import {
	FEATURED_ITEMS_MAX,
	type FeaturedItemsSettings,
} from "@hype/contracts/featured-items";
import { itemCopySchema } from "@hype/contracts/item-copy";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	featuredItemsSettings,
	saveFeaturedItems,
} from "../../services/social/featured-items";

const MINUTE_MS = 60_000;
const tags = ["me"];

/**
 * `function` is on a text item; `itemId` is on a bounty head, whose `id` is a
 * copy. The rest is what the shown copy has (#1621).
 */
const itemSchema = z.object({
	...itemCopySchema.shape,
	copyId: z.string().optional().describe("Your copy that is shown"),
	function: z.string().optional(),
	id: z
		.string()
		.describe("The item's definition, or the copy of a bounty head"),
	image: z.string(),
	itemId: z.string().optional(),
	name: z.string(),
	quality: z.string(),
	type: z.string(),
});

const settingsSchema = z.object({
	choices: z
		.array(itemSchema)
		.describe("Every item you have, the rarest first"),
	items: z
		.array(z.string())
		.describe("Your choice in order; empty means the automatic set"),
	shown: z.array(itemSchema).describe("What your profile shows now"),
});

const saveSchema = z.strictObject({
	items: z.array(z.string().length(24)).max(FEATURED_ITEMS_MAX),
});

const RATE_LIMITS = {
	read: {
		key: "me.featured-items.read",
		max: 60,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	write: {
		key: "me.featured-items.write",
		max: 120,
		store: "mongo",
		windowMs: 60 * MINUTE_MS,
	},
} as const;

export const featuredItemsRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"Your featured items: the saved choice in order (empty: the automatic set, the rarest first), every item you have, and what your profile shows now.",
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: settingsSchema,
			summary: "Your featured items",
			tags,
		}),
		requireUser,
		rateLimit(RATE_LIMITS.read),
		validate("query", noQuerySchema),
		async (c) => {
			const body: FeaturedItemsSettings = await featuredItemsSettings(
				currentUser(c).id
			);
			return c.json(body);
		}
	)
	.put(
		"/",
		describe({
			description: `Replaces your featured items: at most ${FEATURED_ITEMS_MAX} item ids, each once, in the order the card shows them. None is the automatic set. Any item you have can be picked; a bounty head is picked by its copy. A repeat, or an item you don't have (details.items), is 400 VALIDATION_ERROR and saves nothing.`,
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: settingsSchema,
			summary: "Save your featured items",
			tags,
		}),
		requireUser,
		rateLimit(RATE_LIMITS.write),
		idempotent({ required: false }),
		validate("json", saveSchema),
		async (c) => {
			const body: FeaturedItemsSettings = await saveFeaturedItems(
				currentUser(c).id,
				c.req.valid("json").items
			);
			return c.json(body);
		}
	);
