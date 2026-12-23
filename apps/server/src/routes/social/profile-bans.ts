// A player's public ban history (titantf/titan#433), the "Ban history" card
// of their profile. Mounted at /api/social/profiles by ../social.ts, next to
// the profile routes; the full list is the Ban Board (/api/core/bans).
//
//   GET /:steamId/bans    public  latest bans, how many, whether one is active
//
// Session-free (PUBLIC_READS): the same for every viewer, so it never reads
// the user and counts its rate limit per address.
import { playerBanHistorySchema } from "@hype/contracts/public-bans";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, cacheFor, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { playerBanHistory } from "../../services/core/public-bans";

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const profileBanRoutes = new Hono<AppEnv>()
	/** GET /api/social/profiles/:steamId/bans → { active, items, total }. */
	.get(
		"/:steamId/bans",
		describe({
			response: playerBanHistorySchema,
			summary:
				"A player's public ban history: their latest bans, how many they have and whether one is active",
			tags: ["social"],
		}),
		rateLimit({
			by: "ip",
			key: "social.profile-bans",
			// The website's shared reads carry no visitor address, so all of its
			// profile pages count as one address here (titantf/titan#1577).
			max: 1200,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", steamIdParam),
		async (c) => {
			const history = await playerBanHistory(c.req.valid("param").steamId);
			cacheFor(c, 60, { staleWhileRevalidate: 300 });
			return c.json(history);
		}
	);
