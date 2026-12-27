// A player's public ban history (titantf/titan#433), the "Ban history" card
// of their profile. Mounted at /api/social/profiles by ../social.ts, next to
// the profile routes; the full list is the Ban Board (/api/core/bans).
//
//   GET /:steamId/bans    public  latest bans, how many, whether one is active;
//                                 with `type` also old SourceBans mutes and gags
//
// Session-free (PUBLIC_READS): the same for every viewer, so it never reads
// the user and counts its rate limit per address.
import {
	PUBLIC_BAN_TYPE_FILTERS,
	playerBanHistorySchema,
} from "@hype/contracts/public-bans";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	publicReadLimit,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { playerBanHistory } from "../../services/core/public-bans";

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

const historyQuery = z.object({
	type: z.enum(PUBLIC_BAN_TYPE_FILTERS).default("ban"),
});

export const profileBanRoutes = new Hono<AppEnv>()
	/** GET /api/social/profiles/:steamId/bans?type= → { active, items, total }. */
	.get(
		"/:steamId/bans",
		describe({
			response: playerBanHistorySchema,
			summary:
				"A player's public ban history: their latest bans, how many they have and whether one is active. type adds the mutes and gags of the old SourceBans (ban, mute, gag or all; bans only without it).",
			tags: ["social"],
		}),
		publicReadLimit("social.profile-bans"),
		validate("param", steamIdParam),
		validate("query", historyQuery),
		async (c) => {
			const history = await playerBanHistory(
				c.req.valid("param").steamId,
				c.req.valid("query").type
			);
			cacheFor(c, 60, { staleWhileRevalidate: 300 });
			return c.json(history);
		}
	);
