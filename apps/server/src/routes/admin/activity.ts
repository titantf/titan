// Moderation activity + follow-ups (legacy admin.php / external/admin/index.php,
// load_activities.php, _list_activity.php, update_followup.php,
// _followup_update.php, submit_followup.php, _followup_submit.php) and the
// full server log browser.
import {
	followupInputSchema,
	reviewInputSchema,
	SERVER_LOG_STATUS_VALUES,
} from "@hype/contracts/admin";
import {
	cursorFilter,
	cursorPage,
	cursorQuerySchema,
} from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../../lib/http";
import {
	currentUser,
	forbidden,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import {
	listLogHostnames,
	listMyActivity,
	listTeamActivity,
	reviewFollowup,
	searchLogs,
	submitFollowup,
	toServerLogDto,
} from "../../services/admin/logs";
import { isRoot } from "./shared";

export const activityRoutes = new Hono<AppEnv>()
	/** GET /api/admin/activity?view=team|mine — root defaults to team, staff to mine. */
	.get(
		"/activity",
		requireRole("mod"),
		validate("query", z.object({ view: z.enum(["team", "mine"]).optional() })),
		async (c) => {
			const root = isRoot(c);
			const view = c.req.valid("query").view ?? (root ? "team" : "mine");
			if (view === "team") {
				if (!root) {
					throw forbidden("Root only");
				}
				return c.json({ view, ...(await listTeamActivity()) });
			}
			return c.json({ view, ...(await listMyActivity(currentUser(c).id)) });
		}
	)
	/** POST /api/admin/activity/:id/review { action: "request" | "reject" } — root. */
	.post(
		"/activity/:id/review",
		requireRole("root"),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", reviewInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { action } = c.req.valid("json");
			const log = await reviewFollowup(id, action, currentUser(c).id);
			return c.json({ log });
		}
	)
	/** POST /api/admin/activity/:id/followup { explanation } — staff, own logs only. */
	.post(
		"/activity/:id/followup",
		requireRole("mod"),
		rateLimit({ key: "admin.followup", max: 20, windowMs: 60_000 }),
		idempotent(),
		validate("param", z.object({ id: objectId })),
		validate("json", followupInputSchema),
		async (c) => {
			const { id } = c.req.valid("param");
			const { explanation } = c.req.valid("json");
			const log = await submitFollowup(id, currentUser(c).id, explanation);
			return c.json({ log });
		}
	)
	/** GET /api/admin/logs?cursor&limit&q&hostname&status&actor — admin+. */
	.get(
		"/logs",
		requireRole("admin"),
		validate(
			"query",
			cursorQuerySchema.extend({
				actor: objectId.optional(),
				hostname: z.string().max(128).optional(),
				q: z.string().trim().max(100).optional(),
				status: z.enum(SERVER_LOG_STATUS_VALUES).optional(),
			})
		),
		async (c) => {
			const { cursor, limit, actor, hostname, q, status } =
				c.req.valid("query");
			const docs = await searchLogs(
				{ actorId: actor, hostname, limit, q: q || undefined, status },
				cursorFilter(cursor, "_id", -1)
			);
			const page = cursorPage(docs, limit, (d) => ({
				id: d._id,
				v: String(d._id),
			}));
			return c.json({ ...page, items: page.items.map(toServerLogDto) });
		}
	)
	/** GET /api/admin/logs/hostnames — filter options. */
	.get("/logs/hostnames", requireRole("admin"), async (c) =>
		c.json({ hostnames: await listLogHostnames() })
	);
