// /api/me/nav-layout: the signed-in player's sidebar layouts, one per surface
// ("web" for titan.tf, "launcher" for the desktop app). Shape, limits and
// paths are @hype/contracts/nav-layout.
//
//   GET     /                both surfaces, null where default        signed in
//   PUT     /:surface        body NavLayout, replaces it; answers it  signed in
//   DELETE  /:surface        back to default; { removed }            signed in
//
// Every route acts on the session's own account: no route takes a user id.

import {
	NAV_LAYOUT_LIMITS as LIMITS,
	type NavLayout,
	type NavLayoutRemoved,
	type NavLayouts,
	navLayoutRemovedSchema,
	navLayoutSchema,
	navLayoutsSchema,
	navSurfaceSchema,
} from "@hype/contracts/nav-layout";
import { noQuerySchema } from "@hype/contracts/tf2-shared/query";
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
import {
	readNavLayouts,
	removeNavLayout,
	saveNavLayout,
} from "../../services/nav-layout/store";

const MINUTE_MS = 60_000;
const tags = ["me"];

/** The per-account limits, by name, for the route tests. */
export const NAV_LAYOUT_RATE_LIMITS = {
	read: {
		key: "me.nav-layout.read",
		max: LIMITS.readsPerMinute,
		store: "memory",
		windowMs: MINUTE_MS,
	},
	/** One budget for saves and resets, so toggling cannot spam writes. */
	write: {
		key: "me.nav-layout.write",
		max: LIMITS.writesPerHour,
		store: "mongo",
		windowMs: 60 * MINUTE_MS,
	},
} as const;

const surfaceParam = z.object({ surface: navSurfaceSchema });
const writeLimit = rateLimit(NAV_LAYOUT_RATE_LIMITS.write);

export const navLayoutRoutes = new Hono<AppEnv>()
	.get(
		"/",
		describe({
			description:
				"Both surfaces' layouts; null for a surface the player never changed or reset.",
			errors: [{ code: "VALIDATION_ERROR", status: 400 }],
			response: navLayoutsSchema,
			summary: "Your sidebar layouts",
			tags,
		}),
		requireUser,
		rateLimit(NAV_LAYOUT_RATE_LIMITS.read),
		validate("query", noQuerySchema),
		async (c) => {
			const body: NavLayouts = await readNavLayouts(currentUser(c).id);
			return c.json(body);
		}
	)
	.put(
		"/:surface",
		describe({
			description: `Replaces the layout of one surface ("web" or "launcher"). At most ${LIMITS.sections} sections and ${LIMITS.idsPerSection} ids per list, ids up to ${LIMITS.idLength} characters; ids the server does not know are kept. The answer carries the server's save time in updatedAt.`,
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: navLayoutSchema,
			summary: "Save your sidebar layout",
			tags,
		}),
		requireUser,
		writeLimit,
		idempotent({ required: false }),
		validate("param", surfaceParam),
		validate("json", navLayoutSchema),
		async (c) => {
			const body: NavLayout = await saveNavLayout(
				currentUser(c).id,
				c.req.valid("param").surface,
				c.req.valid("json")
			);
			return c.json(body);
		}
	)
	.delete(
		"/:surface",
		describe({
			description:
				"Resets one surface's sidebar to the default; removed says whether a layout was saved.",
			errors: [
				{ code: "VALIDATION_ERROR", status: 400 },
				{ code: "RATE_LIMITED", status: 429 },
			],
			response: navLayoutRemovedSchema,
			summary: "Reset your sidebar layout",
			tags,
		}),
		requireUser,
		writeLimit,
		idempotent({ required: false }),
		validate("param", surfaceParam),
		async (c) => {
			const body: NavLayoutRemoved = {
				removed: await removeNavLayout(
					currentUser(c).id,
					c.req.valid("param").surface
				),
			};
			return c.json(body);
		}
	);
