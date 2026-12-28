// GET /api/social/link-card?url=...: the card a post draws for its first link
// (#237), read from the linked page's head by the server under the SSRF guard
// (services/social/link-cards). Public: signed-out readers see cards too.
import {
	linkCardQuerySchema,
	linkCardResponseSchema,
} from "@hype/contracts/link-card-schemas";
import { Hono } from "hono";

import { type AppEnv, cacheFor, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { linkCards } from "../../services/social/link-cards";
import { headCardFor } from "../../services/social/link-cards/head-card";

/** Browsers keep a card this long; the server keeps it a day. */
const CARD_MAX_AGE_S = 3600;

export const linkCardRoutes = new Hono<AppEnv>().get(
	"/link-card",
	describe({
		description:
			"The page's title, description, site name and picture from its Open Graph tags. `card` is null when the address may not be read (private network, other ports), could not be read, or has nothing to show. A titan.tf link to a Bounty Head brings the head in `item`.",
		response: linkCardResponseSchema,
		summary: "Link card of an outside page",
		tags: ["social"],
	}),
	rateLimit({
		key: "social.link-card",
		max: 120,
		store: "memory",
		windowMs: 60_000,
	}),
	validate("query", linkCardQuerySchema),
	async (c) => {
		const { url } = c.req.valid("query");
		const card = (await headCardFor(url)) ?? (await linkCards.cardFor(url));
		cacheFor(c, CARD_MAX_AGE_S, { staleWhileRevalidate: 600 });
		return c.json({ card });
	}
);
