// The MvM Book of a player (#4074). Mounted at /api/social/profiles by
// ../social.ts, next to the profile routes.
//
//   GET /:steamId/missions/book   finished missions, stars and chests
//
// The answer depends on the viewer (a private profile), so it is never cached
// publicly.
import type { MissionBook } from "@hype/contracts/mission-book";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, forbidden, rateLimit, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { canViewProfile, loadProfileDoc } from "../../services/social/profiles";
import { missionBook } from "../../services/stats/mission-book";
import { missionBookResponse } from "../stats/mission-book-schemas";
import { viewerOf } from "./context";

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const profileMissionBookRoutes = new Hono<AppEnv>().get(
	"/:steamId/missions/book",
	describe({
		errors: [
			{ code: "NOT_FOUND", status: 404 },
			{
				code: "FORBIDDEN",
				description: "The profile is private",
				status: 403,
			},
		],
		response: missionBookResponse,
		summary:
			"A player's MvM Book: every MvM mission with rewards by map, which ones they finished, their stars, and the star chests and map chests they have.",
		tags: ["social"],
	}),
	rateLimit({ key: "social.mission-book", max: 60, windowMs: 60_000 }),
	validate("param", steamIdParam),
	async (c) => {
		const viewer = viewerOf(c);
		const profile = await loadProfileDoc(c.req.valid("param").steamId);
		if (!canViewProfile(profile, viewer)) {
			throw forbidden("This profile is private.");
		}
		return c.json<MissionBook>({
			...(await missionBook(profile.steamId)),
			owner: {
				avatar: profile.avatar,
				isOwner: viewer?.id === String(profile.userId),
				name: profile.name,
				steamId: profile.steamId,
			},
		});
	}
);
