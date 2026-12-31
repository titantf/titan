// Where an accepted Workshop item goes, and its price there (#1352).
//
//   GET  /api/workshop/destinations               live list + item categories
//   GET  /api/workshop/submissions/:id/placement  the pick (Shop when none)
//   PUT  /api/workshop/submissions/:id/placement  creator while pending, or mod;
//                                                 409 when `seen` is outdated
//
// POST /api/workshop/submissions takes the same `placement` at creation.
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	getPlacement,
	listDestinations,
	setPlacement,
} from "../../services/workshop/destinations";
import { actorOf, idParam, optionalActor } from "./schemas";

export const placementBody = z.object({
	currency: z.enum(["credits", "gems"]).nullable().default(null),
	destination: z.string().min(1).max(64),
	/** credits: cents; gems: whole gems. */
	price: z.number().int().min(0).max(100_000_000).default(0),
});

/** A new pick, and the one the form was opened with (WorkshopPlacementChange). */
const placementChangeBody = placementBody.extend({
	seen: z
		.object({
			currency: z.enum(["credits", "gems"]).nullable(),
			destination: z.string().max(64),
			// Without the ceiling: an old item may have a higher price.
			price: z.number().int().min(0),
		})
		.optional(),
});

const currencySchema = z.enum(["credits", "gems"]);

/** `GET /api/workshop/destinations` (WorkshopDestinations). */
const destinationsResponse = z.object({
	categories: z.array(z.string()),
	destinations: z.array(
		z.object({
			currencies: z.array(currencySchema),
			description: z.string(),
			id: z.string(),
			kind: z.enum(["battlepass", "chest", "shop", "supply"]),
			label: z.string(),
		})
	),
});

/** A submission's placement (WorkshopPlacementView). */
const placementResponse = z.object({
	canEdit: z.boolean(),
	currency: currencySchema.nullable(),
	destination: z.string(),
	itemId: z.string().nullable(),
	label: z.string(),
	live: z.boolean(),
	placedAt: z.string().nullable(),
	price: z.number().int(),
});

/** `placement` of a new submission's body, when it sent one (the rest is ./schemas). */
export const createPlacementBody = z.object({
	placement: placementBody.optional(),
});

export const destinationRoutes = new Hono<AppEnv>().get(
	"/",
	describe({
		response: destinationsResponse,
		summary: "Where Workshop items can go, and their categories",
	}),
	async (c) => {
		cacheFor(c, 30);
		return c.json(await listDestinations());
	}
);

export const placementRoutes = new Hono<AppEnv>()
	.get(
		"/:id/placement",
		describe({
			response: placementResponse,
			summary: "Where this item goes when accepted",
		}),
		validate("param", idParam),
		async (c) =>
			c.json(await getPlacement(c.req.valid("param").id, optionalActor(c)))
	)
	.put(
		"/:id/placement",
		describe({
			response: placementResponse,
			summary: "Change where this item goes and its price",
		}),
		requireUser,
		rateLimit({ key: "workshop.placement", max: 30, windowMs: 3_600_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", placementChangeBody),
		async (c) =>
			c.json(
				await setPlacement(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	);
