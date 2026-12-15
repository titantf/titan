// Defeat the 7 Legends: the season hunt of Return of the Legends. Mounted at
// /api/legends by ./index.ts.
//
//   GET   /admin                    root    the roster, health and the flag
//   PUT   /admin/roster             root    load (or, before the first hit, replace) the seven
//   PATCH /admin/legends/:slot      root    change one legend (an unknown class, health)
//   GET   /                         anyone  the hunt: seven cards (cached 10 s)
//   GET   /me                       user    the viewer's damage, final blows and banners
//
// The public routes sit behind the `legendsHunt` flag (off by default): they
// 404 while it is off and are left out of /api/openapi.json. The admin routes
// are registered before the flag, so a roster can be loaded and checked while
// the hunt is still hidden; they are unlisted with the rest.
import {
	type LegendsAdmin,
	legendPatchSchema,
	legendSlotParamSchema,
	legendsAdminSchema,
	legendsHuntSchema,
	legendsMeSchema,
	legendsRosterInputSchema,
} from "@hype/contracts/legends-hunt";
import { mongoose, ProfileModel } from "@hype/db";
import { Hono } from "hono";

import { requireFlag } from "../lib/flags";
import {
	type AppContext,
	type AppEnv,
	cacheFor,
	currentUser,
	HttpError,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import {
	adminLegends,
	publicHunt,
	viewerLegends,
} from "../services/legends/read";
import {
	legendsNotFound,
	loadRoster,
	patchLegend,
} from "../services/legends/roster";

const TAGS = ["legends"];
const ADMIN_ERRORS = [
	{ code: "LEGENDS_NOT_FOUND", status: 404 },
	{ code: "LEGENDS_INVALID", status: 400 },
	{ code: "LEGENDS_STARTED", status: 409 },
];

const meLimit = rateLimit({ key: "legends.me", max: 60, windowMs: 60_000 });

/** The signed-in viewer's SteamID64 and user id (404 without a profile). */
async function viewerOf(c: AppContext) {
	const user = currentUser(c);
	const profile =
		c.get("profile") ??
		(await ProfileModel.findOne({ userId: user.id }, { steamId: 1 }).lean<{
			steamId?: string;
		}>());
	if (!profile?.steamId) {
		throw new HttpError(404, "PROFILE_NOT_FOUND", "Profile not found");
	}
	return {
		steamId: profile.steamId,
		userId: new mongoose.Types.ObjectId(String(user.id)),
	};
}

const adminRoutes = new Hono<AppEnv>()
	.use(requireRole("root"))
	.get(
		"/",
		describe({
			response: legendsAdminSchema,
			summary:
				"The legends roster with health, the plugin's fields and the flag",
			tags: TAGS,
		}),
		async (c) => {
			const body: LegendsAdmin = await adminLegends();
			return c.json(body);
		}
	)
	.put(
		"/roster",
		describe({
			errors: ADMIN_ERRORS,
			response: legendsAdminSchema,
			summary:
				"Load the seven legends of the season (replace only before the first hit)",
			tags: TAGS,
		}),
		idempotent(),
		validate("json", legendsRosterInputSchema),
		async (c) => {
			await loadRoster(staffActorOf(c), c.req.valid("json"));
			return c.json(await adminLegends());
		}
	)
	.patch(
		"/legends/:slot",
		describe({
			errors: ADMIN_ERRORS,
			response: legendsAdminSchema,
			summary: "Change one legend: class, loadout, art, health or wake time",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", legendSlotParamSchema),
		validate("json", legendPatchSchema),
		async (c) => {
			await patchLegend(
				staffActorOf(c),
				c.req.valid("param").slot,
				c.req.valid("json")
			);
			return c.json(await adminLegends());
		}
	);

export const legendsRoutes = new Hono<AppEnv>()
	.route("/admin", adminRoutes)
	.use(requireFlag("legendsHunt"))
	.get(
		"/",
		describe({
			errors: [{ code: "LEGENDS_NOT_FOUND", status: 404 }],
			response: legendsHuntSchema,
			summary:
				"Defeat the 7 Legends: each legend's card, health, final blow and top 10",
			tags: TAGS,
		}),
		async (c) => {
			const hunt = await publicHunt();
			if (!hunt) {
				throw legendsNotFound();
			}
			cacheFor(c, 10, { staleWhileRevalidate: 10 });
			return c.json(hunt);
		}
	)
	.get(
		"/me",
		describe({
			errors: [{ code: "PROFILE_NOT_FOUND", status: 404 }],
			response: legendsMeSchema,
			summary: "Your damage on each legend, your final blows and your banners",
			tags: TAGS,
		}),
		requireUser,
		meLimit,
		async (c) => c.json(await viewerLegends(await viewerOf(c)))
	);
