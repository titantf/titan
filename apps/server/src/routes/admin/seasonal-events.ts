// Seasonal events (titantf/titan#144) for staff. Mounted at /api/admin by
// ../admin.ts; visitors read them at /api/events/seasonal.
//
//   GET    /seasonal-events      admin  every event, drafts too, newest first
//   POST   /seasonal-events      admin  add one
//   PUT    /seasonal-events/:id  admin  replace one (the whole event)
//   DELETE /seasonal-events/:id  admin  delete one for good
import {
	seasonalEventInputSchema,
	staffSeasonalEventSchema,
	staffSeasonalEventsSchema,
} from "@hype/contracts/seasonal-events";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	rateLimit,
	requireAccess,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createSeasonalEvent,
	deleteSeasonalEvent,
	listStaffSeasonalEvents,
	updateSeasonalEvent,
} from "../../services/events/seasonal";
import { actorOf, idParam } from "./shared";

const writeLimit = rateLimit({
	key: "admin.seasonal-events.write",
	max: 60,
	store: "memory",
	windowMs: 60_000,
});

const notFoundError = [{ code: "NOT_FOUND", status: 404 }] as const;
const conflictError = { code: "CONFLICT", status: 409 } as const;

export const seasonalEventsAdminRoutes = new Hono<AppEnv>()
	.get(
		"/seasonal-events",
		describe({
			response: staffSeasonalEventsSchema,
			summary: "Every seasonal event, drafts too, newest first",
		}),
		requireAccess("seasonalEvents"),
		async (c) => c.json({ items: await listStaffSeasonalEvents() })
	)
	.post(
		"/seasonal-events",
		describe({
			response: staffSeasonalEventSchema,
			status: 201,
			summary: "Add a seasonal event",
		}),
		requireAccess("seasonalEvents"),
		writeLimit,
		idempotent(),
		validate("json", seasonalEventInputSchema),
		async (c) =>
			c.json(await createSeasonalEvent(actorOf(c), c.req.valid("json")), 201)
	)
	.put(
		"/seasonal-events/:id",
		describe({
			description:
				"With `version` an event that somebody changed since is left alone.",
			errors: [...notFoundError, conflictError],
			response: staffSeasonalEventSchema,
			summary: "Change a seasonal event",
		}),
		requireAccess("seasonalEvents"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		validate("json", seasonalEventInputSchema),
		async (c) =>
			c.json(
				await updateSeasonalEvent(
					actorOf(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/seasonal-events/:id",
		describe({
			errors: [...notFoundError],
			response: z.object({ ok: z.literal(true) }),
			summary: "Delete a seasonal event for good",
		}),
		requireAccess("seasonalEvents"),
		writeLimit,
		idempotent(),
		validate("param", idParam),
		async (c) => {
			await deleteSeasonalEvent(actorOf(c), c.req.valid("param").id);
			return c.json({ ok: true as const });
		}
	);
