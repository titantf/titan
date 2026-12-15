// "New" badges the signed-in player has opened (/api/core/seen-badges). The
// list itself rides on `/me` and `/viewer` (`seenBadges`), so the web shell has
// it in the first HTML and a seen badge never flashes.
import {
	SEEN_BADGE_ID_PATTERN,
	SEEN_BADGE_IDS_PER_CALL,
	type SeenBadgesResponse,
} from "@hype/contracts/core";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	currentProfile,
	HttpError,
	rateLimit,
	requireUser,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { addSeenBadges } from "../../services/core/seen-badges";

const seenBadgesInput = z.object({
	ids: z
		.array(z.string().regex(SEEN_BADGE_ID_PATTERN, "Not a badge id"))
		.min(1)
		.max(SEEN_BADGE_IDS_PER_CALL),
});

const seenBadgesResponse = z.object({
	seenBadges: z
		.array(z.string())
		.describe("The account's full list after the write"),
});

export const seenBadgesRoutes = new Hono<AppEnv>()
	/**
	 * PUT /api/core/seen-badges { ids } → { seenBadges }. Adds the ids to the
	 * account's list (never removes one) and answers the full list. The same
	 * ids again change nothing, so a retry or a second device is harmless.
	 */
	.put(
		"/",
		describe({
			errors: [{ code: "PROFILE_NOT_FOUND", status: 404 }],
			response: seenBadgesResponse,
			summary: 'Mark "New" badges as opened',
		}),
		requireUser,
		rateLimit({ key: "core.seen-badges", max: 60, windowMs: 10 * 60_000 }),
		validate("json", seenBadgesInput),
		async (c) => {
			const seenBadges = await addSeenBadges(
				currentProfile(c)._id,
				c.req.valid("json").ids
			);
			if (!seenBadges) {
				throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
			}
			const body: SeenBadgesResponse = { seenBadges };
			return c.json(body);
		}
	);
