// Favourite shop items (owner seq 2117). PUT and DELETE are idempotent by
// themselves (a star is one unique row), so a retry never needs a key.
import {
	itemRefSchema,
	storeFavouriteResultSchema,
	storeFavouritesResponseSchema,
} from "@hype/contracts/commerce";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { currentUser, rateLimit, requireUser, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import {
	addStoreFavourite,
	listStoreFavourites,
	removeStoreFavourite,
} from "../../services/commerce/favourites";

const tags = ["commerce"];
const itemParam = z.object({ id: itemRefSchema });
const favouriteLimit = rateLimit({
	key: "commerce.favourite",
	max: 60,
	windowMs: 60_000,
});

export const favouriteRoutes = new Hono<AppEnv>()
	/** GET /shop/favourites: the signed-in player's starred shop items. */
	.get(
		"/shop/favourites",
		describe({
			response: storeFavouritesResponseSchema,
			summary: "List my favourite shop items",
			tags,
		}),
		requireUser,
		async (c) => c.json(await listStoreFavourites(currentUser(c).id))
	)
	/** PUT /shop/favourites/:id: star a shop item. */
	.put(
		"/shop/favourites/:id",
		describe({
			response: storeFavouriteResultSchema,
			summary: "Favourite a shop item",
			tags,
		}),
		requireUser,
		favouriteLimit,
		validate("param", itemParam),
		async (c) =>
			c.json(
				await addStoreFavourite(currentUser(c).id, c.req.valid("param").id)
			)
	)
	/** DELETE /shop/favourites/:id: remove a star. */
	.delete(
		"/shop/favourites/:id",
		describe({
			response: storeFavouriteResultSchema,
			summary: "Unfavourite a shop item",
			tags,
		}),
		requireUser,
		favouriteLimit,
		validate("param", itemParam),
		async (c) =>
			c.json(
				await removeStoreFavourite(currentUser(c).id, c.req.valid("param").id)
			)
	);
