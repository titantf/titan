// Work package: the medal collection (titantf/titan#769). Mounted at
// /api/medals by ./index.ts.
//
//   GET /progress            user    progress toward the family medals
//                                    (contributor, donor, years, Smissmas,
//                                    Secret Santa, challenges, contracts), the
//                                    player's own
//   GET /players/:steamId    public  anyone's medals for the profile's Medals
//                                    card: the same progress cut to what a
//                                    medal shows, and the legacy medal held
import {
	medalProgressSchema,
	playerMedalsSchema,
} from "@hype/contracts/medal-progress";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	cacheFor,
	currentProfile,
	currentUser,
	rateLimit,
	requireUser,
	validate,
} from "../lib/http";
import { describe } from "../lib/route-meta";
import { grantedList } from "../services/medals/granted";
import { playerMedalsFor } from "../services/medals/player";
import { medalProgress } from "../services/medals/progress";
import { viewerOf } from "./social/context";

// A handful of indexed reads per view, the collection page's only extra one.
const progressLimit = rateLimit({
	key: "medals.progress",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

// One read per profile view, served from the server copy most of the time;
// signed out, it counts per address.
const playerLimit = rateLimit({
	key: "medals.player",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const steamIdParam = z.object({
	steamId: z.string().regex(/^\d{17}$/, "Invalid SteamID64"),
});

export const medalsRoutes = new Hono<AppEnv>()
	/** GET /api/medals/progress → counts and years behind each family medal. */
	.get(
		"/progress",
		describe({
			response: medalProgressSchema,
			summary: "Your progress toward the family medals",
			tags: ["medals"],
		}),
		requireUser,
		progressLimit,
		async (c) => {
			const user = currentUser(c);
			const profile = currentProfile(c);
			const createdAt = user.createdAt ? new Date(user.createdAt) : null;
			const [progress, granted] = await Promise.all([
				medalProgress({
					createdAt,
					steamId: profile.steamId,
					userId: String(user.id),
				}),
				grantedList(String(user.id)),
			]);
			return c.json({ ...progress, granted });
		}
	)
	/** GET /api/medals/players/:steamId → a player's medals, for their profile. */
	.get(
		"/players/:steamId",
		describe({
			errors: [
				{ code: "FORBIDDEN", status: 403 },
				{ code: "NOT_FOUND", status: 404 },
			],
			response: playerMedalsSchema,
			summary:
				"A player's medals for their profile: progress toward the family medals (the donor total as its tier only, the join date as its day) and the legacy medal they hold. A private profile answers only its owner and staff.",
			tags: ["medals"],
		}),
		validate("param", steamIdParam),
		playerLimit,
		async (c) => {
			const res = await playerMedalsFor(
				c.req.valid("param").steamId,
				viewerOf(c)
			);
			// A private profile answers per viewer: it keeps `private, no-store`.
			if (res.shared) {
				cacheFor(c, 120, { staleWhileRevalidate: 600 });
			}
			return c.json(res.body);
		}
	);
