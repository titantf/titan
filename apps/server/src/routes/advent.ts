// Advent calendar: 25 doors, one a day (UTC), opened after 30 minutes of play
// that day. Mounted at /api/advent by ./index.ts.
//
//   GET  /                      anyone  the calendar and each door's state for the viewer
//   POST /doors/:day/open       user    open a door (pays once; idempotent)
//   /admin/*                    root    read and edit the doors (./advent/admin.ts)
//
// A door cannot be bought, skipped or gifted: there is no route for it.
import type { AdventOpenResult, AdventState } from "@hype/contracts/advent";
import {
	adventDayParamSchema,
	adventOpenResultSchema,
	adventStateSchema,
} from "@hype/contracts/advent";
import { ProfileModel } from "@hype/db";
import { Hono } from "hono";
import type { AppContext, AppEnv } from "../lib/http";
import { HttpError, rateLimit, requireUser, validate } from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { openDoor } from "../services/advent/open";
import type { AdventViewerRef } from "../services/advent/state";
import { getAdventState } from "../services/advent/state";
import { rewardViewer } from "../services/advent/views";
import { adventAdminRoutes } from "./advent/admin";

const TAGS = ["advent"];

const openLimit = rateLimit({ key: "advent.open", max: 20, windowMs: 60_000 });

/** The signed-in viewer, or null. The profile gives the SteamID64. */
async function viewerOf(c: AppContext): Promise<AdventViewerRef | null> {
	const user = c.get("user");
	if (!user) {
		return null;
	}
	const profile =
		c.get("profile") ??
		(await ProfileModel.findOne({ userId: user.id }, { steamId: 1 }).lean<{
			steamId?: string;
		}>());
	return profile?.steamId
		? { steamId: profile.steamId, userId: String(user.id) }
		: null;
}

export const adventRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			response: adventStateSchema,
			summary:
				"The advent calendar with each door's state for the viewer (rewards only for doors the viewer opened)",
			tags: TAGS,
		}),
		async (c) => {
			const body: AdventState = await getAdventState(await viewerOf(c));
			return c.json(body);
		}
	)
	.post(
		"/doors/:day/open",
		describe({
			errors: [
				{ code: "ADVENT_NOT_FOUND", status: 404 },
				{ code: "ADVENT_BANNED", status: 403 },
				{ code: "ADVENT_NOT_LIVE", status: 409 },
				{ code: "ADVENT_OVER", status: 409 },
				{ code: "ADVENT_DOOR_NOT_YET", status: 409 },
				{ code: "ADVENT_DOOR_MISSED", status: 409 },
				{ code: "ADVENT_NEED_PLAY", status: 409 },
				{ code: "ADVENT_SNOW_NEED_PLAY", status: 409 },
				{ code: "ADVENT_SNOW_ORDER", status: 409 },
			],
			response: adventOpenResultSchema,
			summary:
				"Open a door on its UTC day after 30 minutes of play (pays once)",
			tags: TAGS,
		}),
		requireUser,
		openLimit,
		idempotent(),
		validate("param", adventDayParamSchema),
		async (c) => {
			const viewer = await viewerOf(c);
			if (!viewer) {
				throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
			}
			const { day } = c.req.valid("param");
			const outcome = await openDoor(viewer, day);
			const view = await rewardViewer([
				outcome.claim.paid,
				outcome.keepsake?.paid ?? [],
			]);
			const body: AdventOpenResult = {
				alreadyOpened: outcome.alreadyOpened,
				day,
				keepsake: outcome.keepsake ? view(outcome.keepsake.paid) : null,
				paid: view(outcome.claim.paid),
				reduced: Boolean(outcome.claim.reduced),
				state: await getAdventState(viewer),
			};
			return c.json(body);
		}
	)
	.route("/admin", adventAdminRoutes);
