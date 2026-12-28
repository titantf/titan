// The list of MvM missions with what a player has on each (#4160). Mounted at
// /api/social/profiles by ../social.ts, next to the profile routes.
//
//   GET /:steamId/missions/list   records, their stars, places and chests
//
// The answer depends on the viewer (a private profile), so it is never cached
// publicly. Without a player: GET /api/stats/leaderboards/missions/list.
import type { MissionList } from "@hype/contracts/mission-list";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, forbidden, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { canViewProfile, loadProfileDoc } from "../../services/social/profiles";
import { readMissionList } from "../stats/mission-list-read";
import {
	missionListResponse,
	playerMissionListQuery,
} from "../stats/mission-list-schemas";
import { viewerOf } from "./context";

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const profileMissionListRoutes = new Hono<AppEnv>().get(
	"/:steamId/missions/list",
	describe({
		description:
			"The list of /api/stats/leaderboards/missions/list, with what the player has on each mission in `mine`, their totals in `own`, and filters and orders of their own: `yours`, and `sort` with next, stars and rank.",
		errors: [
			{ code: "NOT_FOUND", status: 404 },
			{
				code: "FORBIDDEN",
				description: "The profile is private",
				status: 403,
			},
		],
		response: missionListResponse,
		summary:
			"MvM missions with their records and a player's stars, best times, places and chests on them",
		tags: ["social"],
	}),
	rateLimit({ key: "social.mission-list", max: 120, windowMs: 60_000 }),
	validate("param", steamIdParam),
	validate("query", playerMissionListQuery),
	async (c) => {
		const viewer = viewerOf(c);
		const profile = await loadProfileDoc(c.req.valid("param").steamId);
		if (!canViewProfile(profile, viewer)) {
			throw forbidden("This profile is private.");
		}
		const { book, ...list } = await readMissionList(
			c.req.valid("query"),
			profile.steamId
		);
		return c.json<MissionList>({
			...list,
			own: book && {
				extraFinished: book.extraFinished,
				owner: {
					avatar: profile.avatar,
					isOwner: viewer?.id === String(profile.userId),
					name: profile.name,
					steamId: profile.steamId,
				},
				totals: book.totals,
			},
		});
	}
);
