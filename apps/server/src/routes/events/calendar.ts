// /api/events/calendar/** (Townhall posts, legacy calendar.php) and
// /api/events/raids (legacy dailyraid.php).

import { DAILY_RAID_GAMEMODES } from "@hype/db";
import { cursorQuerySchema } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import { cacheFor, notFound, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { renderContentMarkdown } from "../../services/core/format";
import {
	calendarDetail,
	createCalendarPost,
	listCalendar,
	pinnedCalendar,
	updateCalendarPost,
} from "../../services/events/calendar";
import { currentRaid, raidHistory } from "../../services/events/reports";
import { calendarInputSchema } from "../../services/events/validation";
import { actorOf, idParam, mustActor } from "./shared";

const calendarQuery = cursorQuerySchema.extend({
	drafts: z.enum(["0", "1"]).optional(),
});

export const calendarRoutes = new Hono<AppEnv>()
	/** GET /api/events/calendar?drafts=1&cursor= → posts, newest first (drafts for admins). */
	.get(
		"/",
		describe({ summary: "Townhall calendar posts, newest first" }),
		validate("query", calendarQuery),
		async (c) => {
			const { drafts, ...page } = c.req.valid("query");
			return c.json(await listCalendar(actorOf(c), drafts === "1", page));
		}
	)

	/** GET /api/events/calendar/pinned → pinned posts (home page news). */
	.get("/pinned", async (c) => {
		cacheFor(c, 60);
		return c.json({ items: await pinnedCalendar() });
	})

	/** GET /api/events/calendar/:id → post (records a unique view when signed in). */
	.get("/:id", validate("param", idParam), async (c) => {
		const detail = await calendarDetail(
			c.req.valid("param").id,
			actorOf(c),
			renderContentMarkdown
		);
		if (!detail) {
			throw notFound("Calendar post not found");
		}
		return c.json(detail);
	})

	/** POST /api/events/calendar (admin) */
	.post(
		"/",
		describe({ status: 201, summary: "Publish a calendar post" }),
		requireRole("admin"),
		idempotent(),
		validate("json", calendarInputSchema),
		async (c) =>
			c.json(await createCalendarPost(mustActor(c), c.req.valid("json")), 201)
	)

	/** PATCH /api/events/calendar/:id (admin) */
	.patch(
		"/:id",
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", calendarInputSchema),
		async (c) => {
			const res = await updateCalendarPost(
				mustActor(c),
				c.req.valid("param").id,
				c.req.valid("json")
			);
			if (!res) {
				throw notFound("Calendar post not found");
			}
			return c.json(res);
		}
	);

export const raidRoutes = new Hono<AppEnv>()
	/** GET /api/events/raids → { current, history, pool } */
	.get(
		"/",
		describe({ summary: "Today's daily raid and history" }),
		async (c) => {
			const [current, history] = await Promise.all([
				currentRaid(),
				raidHistory(30),
			]);
			const dto = (r: NonNullable<typeof current>) => ({
				day: r.day,
				gamemode: r.gamemode,
				id: String(r._id),
				startedAt: r.startedAt.toISOString(),
			});
			cacheFor(c, 30);
			return c.json({
				current: current ? dto(current) : null,
				history: history.map(dto),
				pool: DAILY_RAID_GAMEMODES,
			});
		}
	);
