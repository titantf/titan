// Trade posts: the "has / wants" board. Mounted at /api/market/posts.
//
//   GET    /                    the board (public; filters, cursor)
//   GET    /count               open posts (tab badge)
//   GET    /catalog?search=     catalogue items for the Wants picker and filters
//   GET    /mine                the caller's posts, every state
//   GET    /usage               the caller's use of the posting limits
//   POST   /                    create a post
//   GET    /:ref                one post by id or share code (+ offers for the owner)
//   PATCH  /:id                 replace the caller's open post
//   POST   /:id/bump            put it on top (once per 30 minutes, free)
//   PUT    /:id/auto-bump       auto-bump on (Titan+) or off
//   POST   /:id/open            show a guild-only post to everyone
//   POST   /:id/close           close it (body: where it sold, optional)
//   GET    /:id/offer-context   what an offer from this post may contain
//   POST   /:id/offers          send a trade offer from this post
//   POST   /admin/:id/close     staff (mod): close with a reason
//
// A post never holds items, credits or gems. The only route that leads to a
// transfer is POST /:id/offers, which creates an ordinary trade offer
// (services/market/trades.ts) tagged with the post id; the poster still has to
// accept it.
import { hasRole } from "@hype/auth";
import { IDEMPOTENCY_HEADER } from "@hype/contracts/idempotency";
import { idResultSchema, TRADE_MESSAGE_MAX } from "@hype/contracts/market";
import { autoBumpBodySchema } from "@hype/contracts/outpost-bump";
import { closeAnswerSchema } from "@hype/contracts/trade-close-schema";
import {
	sendPostOfferSchema,
	TRADE_POST_STATUSES,
	type TradePost,
	type TradePostDetail,
	type TradePostOfferContext,
	type TradePostPage,
	tradePostBodySchema,
	tradePostCatalogSchema,
	tradePostCountSchema,
	tradePostDetailSchema,
	tradePostListQuerySchema,
	tradePostOfferContextSchema,
	tradePostPageSchema,
	tradePostSchema,
	tradePostUsageSchema,
} from "@hype/contracts/trade-posts";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { type Context, Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	objectId,
	rateLimit,
	requireUser,
	unauthorized,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { cleanText } from "../../lib/sanitize";
import { shownRole } from "../../lib/staff-buttons";
import { type Actor, parseDollars } from "../../services/market/common";
import {
	countOpenPosts,
	getPostDetail,
	listBoard,
	listOwnPosts,
	requirePost,
	searchCatalog,
} from "../../services/market/trade-post-list";
import { postOfferContext } from "../../services/market/trade-post-offers";
import {
	bumpPost,
	closePost,
	createPost,
	editPost,
	openPostToEveryone,
	type PostInput,
	type PostWantInput,
	postUsage,
	setAutoBump,
} from "../../services/market/trade-post-write";
import { sendOffer } from "../../services/market/trades";
import { assertNotBanned } from "../chat/context";
import { tradePostAdminRoutes } from "./posts-admin";

function actorOf(c: Context<AppEnv>): Actor {
	const user = currentUser(c);
	const profile = currentProfile(c);
	return {
		name: profile.name || user.name,
		steamId: profile.steamId ?? null,
		userId: user.id,
	};
}

const idParam = z.object({ id: objectId });
/** A post id (24 hex) or its 7-character share code. */
const refParam = z.object({
	ref: z
		.string()
		.trim()
		.regex(/^[a-z0-9]{7,24}$/i, "Invalid post reference"),
});

/**
 * The catalogue search is typed into from the browser (a request per pause).
 * The board and a post are read by the web server too, like the other public
 * market lists, and carry no per-address limit.
 */
const searchLimit = rateLimit({
	key: "market.posts.catalog",
	max: 120,
	store: "memory",
	windowMs: 60_000,
});
/** 10 new posts an hour: the open-post limit, and no faster than bumping. */
const createLimit = rateLimit({
	key: "market.post.create",
	max: 10,
	windowMs: 3_600_000,
});
const writeLimit = rateLimit({
	key: "market.post.write",
	max: 30,
	windowMs: 60_000,
});
/** Same bucket as POST /market/trades: 10 offers a minute in total. */
const offerLimit = rateLimit({
	key: "market.trade-send",
	max: 10,
	windowMs: 60_000,
});

const COUNT_CACHE_SECONDS = 30;

function toWant(
	want: z.output<typeof tradePostBodySchema>["wants"][number]
): PostWantInput {
	if (want.kind === "credits") {
		return { amount: parseDollars(want.amount), kind: "credits" };
	}
	if (want.kind === "gems") {
		return { amount: want.amount, kind: "gems" };
	}
	if (want.kind === "item") {
		return { itemId: want.itemId, kind: "item" };
	}
	return { kind: "offers" };
}

/** Request body → service input (dollars → cents). */
const toInput = (body: z.output<typeof tradePostBodySchema>): PostInput => ({
	allowOffers: body.allowOffers,
	guildOnly: body.guildOnly,
	hasCredits: parseDollars(body.hasCredits),
	hasGems: body.hasGems,
	hasItems: body.hasItems,
	notes: body.notes,
	shareToFeed: body.shareToFeed,
	wants: body.wants.map(toWant),
});

export const tradePostRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: tradePostPageSchema,
			summary:
				"Trade post board: open posts, recently bumped first (guild=1: only those of the caller's guild for its members)",
		}),
		validate("query", tradePostListQuerySchema),
		async (c) => {
			const query = c.req.valid("query");
			const viewerId = c.get("user")?.id ?? null;
			if (viewerId === null && [query.fulfil, query.guild].includes("1")) {
				throw unauthorized();
			}
			const body: TradePostPage = await listBoard(
				{
					...query,
					fulfil: query.fulfil === "1",
					guild: query.guild === "1",
				},
				viewerId
			);
			return c.json(body);
		}
	)
	.get(
		"/count",
		describe({
			response: tradePostCountSchema,
			summary: "Number of open trade posts",
		}),
		async (c) => {
			const open = await countOpenPosts();
			cacheFor(c, COUNT_CACHE_SECONDS);
			return c.json({ open });
		}
	)
	.get(
		"/catalog",
		describe({
			response: tradePostCatalogSchema,
			summary: "Catalogue items by name (Wants picker, board filters)",
		}),
		searchLimit,
		validate(
			"query",
			z.object({ search: z.string().trim().max(60).optional() })
		),
		async (c) =>
			c.json({ items: await searchCatalog(c.req.valid("query").search) })
	)
	.get(
		"/mine",
		describe({
			response: tradePostPageSchema,
			summary: "The caller's trade posts in every state, newest first",
		}),
		requireUser,
		validate(
			"query",
			cursorQuerySchema.extend({
				status: z.enum(TRADE_POST_STATUSES).optional(),
			})
		),
		async (c) => {
			const body: TradePostPage = await listOwnPosts(
				currentUser(c).id,
				c.req.valid("query")
			);
			return c.json(body);
		}
	)
	.get(
		"/usage",
		describe({
			response: tradePostUsageSchema,
			summary: "The caller's open posts and items against the limits",
		}),
		requireUser,
		async (c) => c.json(await postUsage(currentUser(c).id))
	)
	.post(
		"/",
		describe({
			response: tradePostSchema,
			status: 201,
			summary: "Create a trade post (nothing is held or moved)",
		}),
		requireUser,
		createLimit,
		idempotent(),
		validate("json", tradePostBodySchema),
		async (c) => {
			assertNotBanned(c);
			const body: TradePost = await createPost(
				actorOf(c),
				toInput(c.req.valid("json"))
			);
			return c.json(body, 201);
		}
	)
	.route("/admin", tradePostAdminRoutes)
	.get(
		"/:ref",
		describe({
			response: tradePostDetailSchema,
			summary: "One trade post by id or share code (offers for the owner)",
		}),
		validate("param", refParam),
		async (c) => {
			const user = c.get("user");
			const detail = await getPostDetail(
				c.req.valid("param").ref,
				user ? { id: user.id, isStaff: hasRole(user.role, "mod") } : null
			);
			const body: TradePostDetail = {
				...detail,
				canModerate:
					hasRole(shownRole(user?.role), "mod") &&
					detail.post.status === "open",
			};
			return c.json(body);
		}
	)
	.patch(
		"/:id",
		describe({
			response: tradePostSchema,
			summary: "Replace the caller's open trade post (does not bump it)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", tradePostBodySchema),
		async (c) => {
			assertNotBanned(c);
			const body: TradePost = await editPost(
				actorOf(c),
				c.req.valid("param").id,
				toInput(c.req.valid("json"))
			);
			return c.json(body);
		}
	)
	.post(
		"/:id/bump",
		describe({
			errors: [
				{ code: "BUMP_COOLDOWN", status: 409 },
				{ code: "NOT_TRADABLE", status: 409 },
			],
			response: tradePostSchema,
			summary: "Bump the caller's post to the top (once per 30 minutes, free)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			assertNotBanned(c);
			const body: TradePost = await bumpPost(
				actorOf(c),
				c.req.valid("param").id
			);
			return c.json(body);
		}
	)
	.put(
		"/:id/auto-bump",
		describe({
			errors: [
				{ code: "PLUS_REQUIRED", status: 403 },
				{ code: "POST_CLOSED", status: 409 },
			],
			response: tradePostSchema,
			summary: "Switch auto-bump of the caller's post on (Titan+) or off",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", autoBumpBodySchema),
		async (c) => {
			assertNotBanned(c);
			const body: TradePost = await setAutoBump(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").on
			);
			return c.json(body);
		}
	)
	.post(
		"/:id/open",
		describe({
			errors: [{ code: "POST_CLOSED", status: 409 }],
			response: tradePostSchema,
			summary: "Show the caller's guild-only post to everyone from now on",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			assertNotBanned(c);
			const body: TradePost = await openPostToEveryone(
				actorOf(c),
				c.req.valid("param").id
			);
			return c.json(body);
		}
	)
	.post(
		"/:id/close",
		describe({
			response: tradePostSchema,
			summary: "Close the caller's trade post",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", closeAnswerSchema),
		async (c) => {
			const body: TradePost = await closePost(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json")
			);
			return c.json(body);
		}
	)
	.get(
		"/:id/offer-context",
		describe({
			response: tradePostOfferContextSchema,
			summary: "What a trade offer made from this post may ask for",
		}),
		requireUser,
		validate("param", idParam),
		async (c) => {
			const viewerId = currentUser(c).id;
			const post = await requirePost(c.req.valid("param").id, viewerId);
			const body: TradePostOfferContext = await postOfferContext(
				post,
				viewerId
			);
			return c.json(body);
		}
	)
	.post(
		"/:id/offers",
		describe({
			response: idResultSchema,
			status: 201,
			summary: "Send a trade offer from a trade post (the poster must accept)",
		}),
		requireUser,
		offerLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", sendPostOfferSchema),
		async (c) => {
			assertNotBanned(c);
			const body = c.req.valid("json");
			// No trade URL secret: the open post is the permission, and
			// `resolveOfferPartner` limits the offer to what the post shows.
			const result = await sendOffer(
				actorOf(c),
				{
					message: cleanText(body.message, TRADE_MESSAGE_MAX),
					myCredits: parseDollars(body.myCredits),
					myGems: body.myGems,
					myItems: body.myItems,
					partner: "",
					postId: c.req.valid("param").id,
					secret: "",
					taxPercent: body.taxPercent,
					theirCredits: parseDollars(body.theirCredits),
					theirGems: body.theirGems,
					theirItems: body.theirItems,
				},
				c.req.header(IDEMPOTENCY_HEADER)
			);
			return c.json(result, 201);
		}
	);
