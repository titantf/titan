// The network Overcharge Storms (#1973) for staff. Mounted at /api/admin by
// ../admin.ts; visitors read them at /api/events/storms. Every change is in
// the staff log (services/storms/storms.ts).
//
//   GET   /storms             admin  settings, players per hour, Storms of the week
//   PATCH /storms/settings    admin  on or off, times a day, length, gap
//   POST  /storms/start       admin  one more, 10 minutes from now
//   POST  /storms/:id/cancel  admin  call one off, or end the running one
import {
	staffStormsSchema,
	stormIdParamSchema,
	stormSettingsSaveSchema,
} from "@hype/contracts/overcharge-storm";
import { Hono } from "hono";

import {
	type AppEnv,
	rateLimit,
	requireAccess,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	cancelStorm,
	setStormSettings,
	staffStorms,
	startStorm,
} from "../../services/storms/storms";
import { actorOf } from "./shared";

const writeLimit = rateLimit({
	key: "admin.storms.write",
	max: 30,
	store: "memory",
	windowMs: 60_000,
});

export const stormsAdminRoutes = new Hono<AppEnv>()
	.get(
		"/storms",
		describe({
			response: staffStormsSchema,
			summary: "Overcharge Storms: settings, players per hour and the plan",
		}),
		requireAccess("storms"),
		async (c) => c.json(await staffStorms())
	)
	.patch(
		"/storms/settings",
		describe({
			errors: [{ code: "CHANGED_MEANWHILE", status: 409 }],
			response: staffStormsSchema,
			summary: "Change how often and how long Overcharge Storms come",
		}),
		requireAccess("storms"),
		writeLimit,
		idempotent(),
		validate("json", stormSettingsSaveSchema),
		async (c) => c.json(await setStormSettings(actorOf(c), c.req.valid("json")))
	)
	.post(
		"/storms/start",
		describe({
			errors: [{ code: "CONFLICT", status: 409 }],
			response: staffStormsSchema,
			summary: "Start an Overcharge Storm in 10 minutes",
		}),
		requireAccess("storms"),
		writeLimit,
		idempotent(),
		async (c) => c.json(await startStorm(actorOf(c)))
	)
	.post(
		"/storms/:id/cancel",
		describe({
			errors: [
				{ code: "NOT_FOUND", status: 404 },
				{ code: "CONFLICT", status: 409 },
			],
			response: staffStormsSchema,
			summary: "Cancel an Overcharge Storm, or end the running one",
		}),
		requireAccess("storms"),
		writeLimit,
		idempotent(),
		validate("param", stormIdParamSchema),
		async (c) => c.json(await cancelStorm(actorOf(c), c.req.valid("param").id))
	);
