// Advent calendar staff tools (root only). Mounted at /api/advent/admin.
//
//   GET /calendars/:year                    the whole calendar, rewards included
//   PUT /calendars/:year/doors/:day         change a door until its day begins
//   PUT /calendars/:year/streak-reward      set or clear the streak keepsake
import {
	adventAdminCalendarSchema,
	adventDoorEditSchema,
	adventDoorParamSchema,
	adventStreakEditSchema,
	adventYearParamSchema,
} from "@hype/contracts/advent";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffActorOf } from "../../lib/staff-audit";
import {
	adminCalendar,
	editDoor,
	editStreakReward,
} from "../../services/advent/admin";

const TAGS = ["advent"];
const EDIT_ERRORS = [
	{ code: "ADVENT_NOT_FOUND", status: 404 },
	{ code: "ADVENT_DOOR_LOCKED", status: 409 },
	{ code: "ADVENT_REWARD_INVALID", status: 400 },
];

export const adventAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("root"))
	.get(
		"/calendars/:year",
		describe({
			errors: [{ code: "ADVENT_NOT_FOUND", status: 404 }],
			response: adventAdminCalendarSchema,
			summary: "The advent calendar of a year with every door's reward",
			tags: TAGS,
		}),
		validate("param", adventYearParamSchema),
		async (c) => c.json(await adminCalendar(c.req.valid("param").year))
	)
	.put(
		"/calendars/:year/doors/:day",
		describe({
			errors: EDIT_ERRORS,
			response: adventAdminCalendarSchema,
			summary: "Change what a door holds (until its UTC day begins)",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", adventDoorParamSchema),
		validate("json", adventDoorEditSchema),
		async (c) => {
			const { day, year } = c.req.valid("param");
			return c.json(
				await editDoor(staffActorOf(c), year, day, c.req.valid("json"))
			);
		}
	)
	.put(
		"/calendars/:year/streak-reward",
		describe({
			errors: EDIT_ERRORS,
			response: adventAdminCalendarSchema,
			summary: "Set or clear the streak keepsake (until the last door's day)",
			tags: TAGS,
		}),
		idempotent(),
		validate("param", adventYearParamSchema),
		validate("json", adventStreakEditSchema),
		async (c) =>
			c.json(
				await editStreakReward(
					staffActorOf(c),
					c.req.valid("param").year,
					c.req.valid("json")
				)
			)
	);
