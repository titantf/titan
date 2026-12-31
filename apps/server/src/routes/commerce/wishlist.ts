// The wishlist (#4987), mounted under /api/commerce. The changes of a list are
// safe to send twice by themselves; the gift pays, so it needs a key.
import { purchaseResultSchema } from "@hype/contracts/commerce";
import {
	bookGapsSchema,
	friendWishlistsSchema,
	ownWishlistSchema,
	playerWishlistSchema,
	wishGiftBodySchema,
	wishIdsSchema,
	wishItemParamSchema,
	wishNoteBodySchema,
	wishOrderBodySchema,
	wishResultSchema,
	wishSectionResultSchema,
} from "@hype/contracts/wishlist";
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
import { bookGapsOf } from "../../services/wishlist/gaps";
import { giftWish } from "../../services/wishlist/gift";
import {
	addWish,
	noteWish,
	orderWishes,
	ownWishlist,
	removeWish,
	wishIds,
} from "../../services/wishlist/list";
import {
	friendWishlists,
	playerWishlist,
} from "../../services/wishlist/players";
import { wishSection } from "../../services/wishlist/sections";
import { viewerOf } from "../social/context";
import { purchaseLimit, requestKey } from "./common";

const tags = ["commerce"];
const playerParam = z.object({
	steamId: z.string().regex(/^\d{17}$/u, "Invalid SteamID64"),
});
const sectionParam = z.object({ key: z.string().min(1).max(60) });
const wishLimit = rateLimit({
	key: "commerce.wishlist",
	max: 60,
	windowMs: 60_000,
});
/**
 * The website sends one call for each item taken off, which is cheap and safe
 * to repeat, so clearing a long list does not use up the limit above (#5379).
 */
const removeLimit = rateLimit({
	key: "commerce.wishlist.remove",
	max: 300,
	windowMs: 60_000,
});
const PRIVATE = { code: "FORBIDDEN", status: 403 };
const NO_PLAYER = { code: "NOT_FOUND", status: 404 };

export const wishlistRoutes = new Hono<AppEnv>()
	/** GET /wishlist: my list. */
	.get(
		"/wishlist",
		describe({
			response: ownWishlistSchema,
			summary: "My wishlist, and who may see it",
			tags,
		}),
		requireUser,
		async (c) => c.json(await ownWishlist(currentUser(c).id))
	)
	/** GET /wishlist/ids: the hearts to fill. */
	.get(
		"/wishlist/ids",
		describe({
			response: wishIdsSchema,
			summary: "The ids of the items on my wishlist",
			tags,
		}),
		requireUser,
		async (c) => c.json(await wishIds(currentUser(c).id))
	)
	/** GET /wishlist/friends: birthdays first. */
	.get(
		"/wishlist/friends",
		describe({
			response: friendWishlistsSchema,
			summary: "Friends with something on their wishlist",
			tags,
		}),
		requireUser,
		async (c) => c.json(await friendWishlists(currentUser(c).id))
	)
	/** GET /wishlist/players/:steamId. */
	.get(
		"/wishlist/players/:steamId",
		describe({
			errors: [PRIVATE, NO_PLAYER],
			response: playerWishlistSchema,
			summary: "A player's wishlist, when I may see it",
			tags,
		}),
		validate("param", playerParam),
		async (c) =>
			c.json(await playerWishlist(c.req.valid("param").steamId, viewerOf(c)))
	)
	/** GET /wishlist/players/:steamId/gaps: a friend's collection book. */
	.get(
		"/wishlist/players/:steamId/gaps",
		describe({
			description:
				"The items a friend misses in the collection book that I have a spare copy of or the shop sells. Empty when we are no friends or the book is private.",
			errors: [NO_PLAYER],
			response: bookGapsSchema,
			summary: "What I can give for a friend's collection book",
			tags,
		}),
		requireUser,
		validate("param", playerParam),
		async (c) =>
			c.json(await bookGapsOf(c.req.valid("param").steamId, currentUser(c).id))
	)
	/** POST /wishlist/players/:steamId/gifts: buy an item for its player. */
	.post(
		"/wishlist/players/:steamId/gifts",
		describe({
			errors: [
				PRIVATE,
				NO_PLAYER,
				{ code: "NOT_PURCHASABLE", status: 400 },
				{ code: "OWN_WISHLIST", status: 400 },
				{ code: "BLOCKED", status: 403 },
				{ code: "PLUS_REQUIRED", status: 403 },
				{ code: "PRICE_CHANGED", status: 409 },
				{ code: "SALE_ENDED", status: 409 },
				{ code: "SALE_NOT_STARTED", status: 409 },
				{ code: "SOLD_OUT", status: 409 },
				{
					code: "WISH_GONE",
					description: "The player just got it. Nothing was charged.",
					status: 409,
				},
			],
			response: purchaseResultSchema,
			summary: "Buy an item a player wishes for, or a friend misses, for them",
			tags,
		}),
		requireUser,
		purchaseLimit,
		idempotent(),
		validate("param", playerParam),
		validate("json", wishGiftBodySchema),
		async (c) => {
			const { id, name, role } = currentUser(c);
			return c.json(
				await giftWish(
					{ id, name, role },
					c.req.valid("param").steamId,
					c.req.valid("json"),
					requestKey(c)
				)
			);
		}
	)
	/** PUT /wishlist/order { itemIds }. */
	.put(
		"/wishlist/order",
		describe({
			response: wishIdsSchema,
			summary: "Save the order of my wishlist",
			tags,
		}),
		requireUser,
		wishLimit,
		validate("json", wishOrderBodySchema),
		async (c) =>
			c.json(await orderWishes(currentUser(c).id, c.req.valid("json").itemIds))
	)
	/** PUT /wishlist/sections/:key: what I miss of a book section. */
	.put(
		"/wishlist/sections/:key",
		describe({
			errors: [{ code: "SECTION_NOT_FOUND", status: 404 }],
			response: wishSectionResultSchema,
			summary: "Add the missing items of a collection section",
			tags,
		}),
		requireUser,
		wishLimit,
		validate("param", sectionParam),
		async (c) =>
			c.json(await wishSection(currentUser(c).id, c.req.valid("param").key))
	)
	/** PUT /wishlist/items/:id. */
	.put(
		"/wishlist/items/:id",
		describe({
			errors: [
				{ code: "ITEM_NOT_FOUND", status: 404 },
				{ code: "WISHLIST_FULL", status: 409 },
			],
			response: wishResultSchema,
			summary: "Put an item on my wishlist",
			tags,
		}),
		requireUser,
		wishLimit,
		validate("param", wishItemParamSchema),
		async (c) =>
			c.json(await addWish(currentUser(c).id, c.req.valid("param").id))
	)
	/** PATCH /wishlist/items/:id { note }. */
	.patch(
		"/wishlist/items/:id",
		describe({
			errors: [{ code: "WISH_NOT_FOUND", status: 404 }],
			response: wishResultSchema,
			summary: "Save the note of an item on my wishlist",
			tags,
		}),
		requireUser,
		wishLimit,
		validate("param", wishItemParamSchema),
		validate("json", wishNoteBodySchema),
		async (c) =>
			c.json(
				await noteWish(
					currentUser(c).id,
					c.req.valid("param").id,
					c.req.valid("json").note
				)
			)
	)
	/** DELETE /wishlist/items/:id. */
	.delete(
		"/wishlist/items/:id",
		describe({
			response: wishResultSchema,
			summary: "Take an item off my wishlist",
			tags,
		}),
		requireUser,
		removeLimit,
		validate("param", wishItemParamSchema),
		async (c) =>
			c.json(await removeWish(currentUser(c).id, c.req.valid("param").id))
	);
