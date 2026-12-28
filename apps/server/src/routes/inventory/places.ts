// Where an item is on the site (#1619): the shop, the Marketplace, the
// viewer's inventory and collection book.
import { itemPlacesSchema } from "@hype/contracts/item-places";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, notFound, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { itemPlaces } from "../../services/inventory/item-places";

const placesLimit = rateLimit({
	key: "inventory.places",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

export const placesRoutes = new Hono<AppEnv>()
	/** The links of the item popover; signed out, only what everyone sees. */
	.get(
		"/places/:itemId",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: itemPlacesSchema,
			summary: "Where an item is on the site",
		}),
		placesLimit,
		validate(
			"param",
			z.object({ itemId: z.string().regex(/^(?:[a-f0-9]{24}|\d{1,9})$/i) })
		),
		validate(
			"query",
			z.object({
				/** One copy: its serial or its inventory id. */
				copy: z
					.string()
					.regex(/^(?:[a-f0-9]{24}|\d{1,12})$/i)
					.optional(),
			})
		),
		async (c) => {
			const places = await itemPlaces(
				c.req.valid("param").itemId,
				c.get("profile")?.userId ?? null,
				c.req.valid("query").copy
			);
			if (!places) {
				throw notFound("Item not found.");
			}
			return c.json(places);
		}
	);
