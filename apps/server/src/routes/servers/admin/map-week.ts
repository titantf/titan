// The map of the week (titantf/titan#377): staff pick a map for a week, keep
// the list the other weeks go through, and switch on that map pools get it.
// Mods can look; admins change it. A pool change follows with the job
// (services/servers/map-week/run).
import {
	MAP_WEEK_LIST_MAX,
	MAP_WEEK_POOL_STATES,
	MAP_WEEK_SOURCES,
} from "@hype/contracts/staff-map-week";
import { type Context, Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../../lib/http";
import { idempotent } from "../../../lib/idempotency";
import { describe } from "../../../lib/route-meta";
import { staffActorOf } from "../../../lib/staff-audit";
import { logStaffAction } from "../../../services/admin/logs";
import { assertEveryServerScope } from "../../../services/admin/server-scope";
import type { LogSave } from "../../../services/servers/map-pools";
import {
	MAP_WEEK_CHANGED,
	MAP_WEEK_LIST_CHANGED,
	setWeekList,
	setWeekLive,
	setWeekMap,
	staffMapWeek,
} from "../../../services/servers/map-week/staff";

const MAP_NAME_MAX = 63;
const mapName = z
	.string()
	.trim()
	.min(1, "Type the map's name")
	.max(MAP_NAME_MAX);

const response = z.object({
	choices: z.array(
		z.object({
			by: z.enum(MAP_WEEK_SOURCES),
			map: z.string(),
			week: z.string(),
		})
	),
	list: z.array(z.string()),
	live: z.boolean(),
	pools: z.array(
		z.object({
			at: z.string().nullable(),
			map: z.string(),
			message: z.string(),
			name: z.string(),
			poolId: z.string(),
			state: z.enum(MAP_WEEK_POOL_STATES),
		})
	),
	week: z.string(),
});

/** The staff log row of a change, by the person who made it. */
const logAs =
	(c: Context<AppEnv>): LogSave =>
	(action, session) =>
		logStaffAction(staffActorOf(c), action, { session });

export const mapWeekRoutes = new Hono<AppEnv>()
	.get(
		"/map-week",
		describe({
			response,
			summary: "The map of the week: picks, list, and the pools that have it",
		}),
		requireRole("mod"),
		async (c) => c.json(await staffMapWeek())
	)
	.put(
		"/map-week/weeks/:week",
		describe({
			errors: [MAP_WEEK_CHANGED],
			response,
			summary: "Pick the map of a week (null: the list picks)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", z.object({ week: z.iso.date() })),
		validate(
			"json",
			z.object({
				map: mapName.nullable(),
				// The map this change started from, as it is stored.
				was: z.string().max(MAP_NAME_MAX).nullable().optional(),
			})
		),
		async (c) => {
			await assertEveryServerScope(staffActorOf(c));
			const { week } = c.req.valid("param");
			const change = { ...c.req.valid("json"), week };
			return c.json(await setWeekMap(change, logAs(c)));
		}
	)
	.put(
		"/map-week/list",
		describe({
			errors: [MAP_WEEK_LIST_CHANGED],
			response,
			summary: "Save the maps the weeks go through, in order",
		}),
		requireRole("admin"),
		idempotent(),
		validate(
			"json",
			z.object({
				maps: z.array(mapName).max(MAP_WEEK_LIST_MAX),
				// The list this change started from, as it is stored.
				was: z
					.array(z.string().max(MAP_NAME_MAX))
					.max(MAP_WEEK_LIST_MAX)
					.optional(),
			})
		),
		async (c) => {
			await assertEveryServerScope(staffActorOf(c));
			return c.json(await setWeekList(c.req.valid("json"), logAs(c)));
		}
	)
	.put(
		"/map-week/live",
		describe({
			response,
			summary: "Switch the map of the week in map pools on or off",
		}),
		requireRole("admin"),
		idempotent(),
		validate("json", z.object({ live: z.boolean() })),
		async (c) => {
			await assertEveryServerScope(staffActorOf(c));
			return c.json(await setWeekLive(c.req.valid("json").live, logAs(c)));
		}
	);
