// /api/me/featured-badges: the medals, level badges and achievements the
// signed-in player shows in their profile's header (#1430). Shapes are
// @hype/contracts/featured-badges; the choice is read with the profile, in
// GET /api/social/profiles/:steamId (`featuredBadges`).
//
//   PUT  /    body { badges: [...ids] } (none: the automatic row)  signed in
//
// The route acts on the session's own account: it takes no user id.

import {
	FEATURED_BADGE_ID,
	FEATURED_BADGES_MAX,
	type FeaturedBadgesSettings,
} from "@hype/contracts/featured-badges";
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
import { saveFeaturedBadges } from "../../services/social/featured-badges";

const settingsSchema = z.object({
	badges: z
		.array(z.string())
		.describe("Your choice in order; empty means the automatic row"),
});

const saveSchema = z.strictObject({
	badges: z.array(z.string().regex(FEATURED_BADGE_ID)).max(FEATURED_BADGES_MAX),
});

export const featuredBadgesRoutes = new Hono<AppEnv>().put(
	"/",
	describe({
		description: `Replaces the badges in your profile's header: at most ${FEATURED_BADGES_MAX} ids, each once, in the order they show. An id is coin:<achievement>, level:<team, contributor or donor> or medal:<medal>. None is the automatic row, your best achievement coins. The profile shows only the ones you have earned. A repeat is 400 VALIDATION_ERROR and saves nothing.`,
		errors: [
			{ code: "VALIDATION_ERROR", status: 400 },
			{ code: "RATE_LIMITED", status: 429 },
		],
		response: settingsSchema,
		summary: "Save your featured badges",
		tags: ["me"],
	}),
	requireUser,
	rateLimit({
		key: "me.featured-badges.write",
		max: 120,
		store: "mongo",
		windowMs: 60 * 60_000,
	}),
	idempotent({ required: false }),
	validate("json", saveSchema),
	async (c) => {
		const body: FeaturedBadgesSettings = await saveFeaturedBadges(
			currentUser(c).id,
			c.req.valid("json").badges
		);
		return c.json(body);
	}
);
