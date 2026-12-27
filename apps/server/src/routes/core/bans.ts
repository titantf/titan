// The public Ban Board (titantf/titan#433), SourceBans style. Mounted at
// /api/core/bans by ../core.ts, next to /bans/status (./home.ts) and
// /bans/appeal (./ban-appeal.ts).
//
//   GET /    public  every ban, newest first, paged; filter by status, a
//                    player's SteamID64, or a name or SteamID64 search; with
//                    `type` also the mutes and gags of the old SourceBans
//
// Session-free (PUBLIC_READS): the answer is the same for every viewer, so
// it never reads the user and counts its rate limit per address.
import {
	PUBLIC_BAN_FILTERS,
	PUBLIC_BAN_TYPE_FILTERS,
	publicBanPageSchema,
} from "@hype/contracts/public-bans";
import { pageQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	publicReadLimit,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { banBoard } from "../../services/core/public-bans";

const boardQuery = pageQuerySchema.extend({
	q: z.string().trim().max(64).optional(),
	status: z.enum(PUBLIC_BAN_FILTERS).default("all"),
	steamId: z
		.string()
		.regex(/^\d{17}$/, "Invalid SteamID64")
		.optional(),
	type: z.enum(PUBLIC_BAN_TYPE_FILTERS).default("ban"),
});

export const banBoardRoutes = new Hono<AppEnv>()
	/** GET /api/core/bans?type=&status=&q=&steamId=&page=&limit= → one page of bans. */
	.get(
		"/",
		describe({
			response: publicBanPageSchema,
			summary:
				"The public Ban Board: every ban, newest first. Filter by status (active, expired, lifted or all), by steamId, or search q by player name or SteamID64. type adds the mutes and gags of the old SourceBans (ban, mute, gag or all; bans only without it): history, never active.",
			tags: ["core"],
		}),
		publicReadLimit("core.ban-board"),
		validate("query", boardQuery),
		async (c) => {
			const page = await banBoard(c.req.valid("query"));
			cacheFor(c, 60, { staleWhileRevalidate: 300 });
			return c.json(page);
		}
	);
