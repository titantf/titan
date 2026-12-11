// Trade listings of the Outpost: items a trader has, for the items, keys and
// metal they want. Mounted at /api/tf2/trading/listings.
//
//   GET    /            the board (public): item filters, q, side=have|want|any
//   POST   /            post a listing (haves from the caller's own backpack)
//   PATCH  /:id         edit the caller's live listing
//   + the shared post routes (post-routes.ts)

import {
	listingBrowseSchema,
	listingInputSchema,
	listingPageSchema,
	listingSchema,
	listingUpdateSchema,
} from "@hype/contracts/tf2-trading/listing";
import { cursorWindow } from "@hype/contracts/tf2-trading/query";
import type { Tf2ListingDoc } from "@hype/db";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { requireUser, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { resolveSearch } from "../../services/tf2/trading/items/search";
import {
	createListing,
	listingBrowseFilter,
	updateListing,
	verifyHavesStillOwned,
} from "../../services/tf2/trading/listings/listing-service";
import { presentListing } from "../../services/tf2/trading/listings/present-listing";
import { tradingDeps } from "../../services/tf2/trading/live-deps";
import {
	findPostPage,
	loadOwnPost,
} from "../../services/tf2/trading/posts/post-store";
import {
	presentAll,
	presentOne,
} from "../../services/tf2/trading/posts/present";
import { assertNotBanned } from "../chat/context";
import { addPostRoutes } from "./post-routes";
import {
	idParam,
	listingCreateLimit,
	readLimit,
	steamActorOf,
	viewerOf,
	writeLimit,
} from "./shared";

const WRITE_ERRORS = [
	{ code: "OFFER_NOT_ALLOWED", status: 400 },
	{ code: "STEAM_ACCOUNT_REQUIRED", status: 403 },
	{ code: "ITEM_UNAVAILABLE", status: 409 },
	{ code: "ASSET_ALREADY_LISTED", status: 409 },
];

const routes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: listingPageSchema,
			summary:
				"The Outpost board: live listings, latest bump first, searched by what they have or want",
		}),
		readLimit,
		validate("query", listingBrowseSchema),
		async (c) => {
			const query = c.req.valid("query");
			const search = await resolveSearch(tradingDeps(), query);
			const page = await findPostPage<Tf2ListingDoc>(
				"listing",
				listingBrowseFilter(query, search),
				{ ...cursorWindow(query), sort: query.sort }
			);
			return c.json({
				items: await presentAll(page.items, presentListing, viewerOf(c)),
				nextCursor: page.nextCursor,
			});
		}
	)
	.post(
		"/",
		describe({
			errors: [...WRITE_ERRORS, { code: "LIMIT_REACHED", status: 409 }],
			response: listingSchema,
			status: 201,
			summary:
				"Post a listing: items from the caller's own Steam backpack for items, keys and metal",
		}),
		requireUser,
		listingCreateLimit,
		idempotent(),
		validate("json", listingInputSchema),
		async (c) => {
			assertNotBanned(c);
			// SECURITY PASS: the owner and their Steam id come from the session
			const owner = steamActorOf(c);
			const listing = await createListing(
				tradingDeps(),
				owner,
				c.req.valid("json")
			);
			return c.json(await presentOne(listing, presentListing, owner), 201);
		}
	)
	.patch(
		"/:id",
		describe({
			errors: [...WRITE_ERRORS, { code: "POST_CLOSED", status: 409 }],
			response: listingSchema,
			summary: "Edit the caller's live listing (does not bump it)",
		}),
		requireUser,
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", listingUpdateSchema),
		async (c) => {
			assertNotBanned(c);
			const owner = steamActorOf(c);
			const listing = await loadOwnPost<Tf2ListingDoc>(
				"listing",
				c.req.valid("param").id,
				owner
			);
			const updated = await updateListing(
				tradingDeps(),
				owner,
				listing,
				c.req.valid("json")
			);
			return c.json(await presentOne(updated, presentListing, owner));
		}
	);

addPostRoutes(routes, {
	beforeBump: verifyHavesStillOwned,
	kind: "listing",
	pageSchema: listingPageSchema,
	present: presentListing,
	schema: listingSchema,
});

export const listingRoutes = routes;
