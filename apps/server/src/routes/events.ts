// Work package: events
//
// Events calendar (live / upcoming / RSVP / comments / moderation), Townhall
// calendar posts and daily raids. Mounted at /api/events (pre-wired).
// Service errors (`EventError`) are DomainErrors rendered by the global
// onError; every mutation requires an Idempotency-Key.
//
// Legacy → API:
//   external/events/index.php + _list_events.php → GET /, GET /range
//   external/events/event.php                    → GET /:id, PUT /:id/rsvp, POST /:id/{delete,restore,approve}, /:id/comments
//   external/events/event_new.php, events.php    → POST /
//   external/events/event_edit.php               → GET /:id/edit, PATCH /:id
//   external/events/events.php ("My Events")     → GET /mine (+ GET /participated)
//   external/admin/events.php                    → GET /admin
//   calendar.php                                 → /calendar/**  (./events/calendar.ts)
//   dailyraid.php                                → GET /raids    (./events/calendar.ts)

import type { EventDetail } from "@hype/contracts/events";
import {
	cursorQuerySchema,
	pageQuerySchema,
	parsePage,
} from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";
import type { AppEnv } from "../lib/http";
import {
	forbidden,
	notFound,
	objectId,
	rateLimit,
	requireRole,
	requireUser,
	validate,
} from "../lib/http";
import { idempotent } from "../lib/idempotency";
import { describe } from "../lib/route-meta";
import { staffActorOf } from "../lib/staff-audit";
import { logStaffAction } from "../services/admin/logs";
import {
	renderContentMarkdown,
	renderMarkdownWithTokens,
} from "../services/core/format";
import { canEdit, canView, loadEvent } from "../services/events/access";
import {
	addComment,
	deleteComment,
	listComments,
	recordEventView,
} from "../services/events/engagement";
import {
	approveEvent,
	createEvent,
	deleteEvent,
	restoreEvent,
	updateEvent,
} from "../services/events/events";
import { integrations, safely } from "../services/events/integrations";
import {
	eventDetail,
	eventForEdit,
	eventsInRange,
	liveAndSoon,
	myEvents,
	participatedEvents,
} from "../services/events/queries";
import { announceNewEvent } from "../services/events/reports";
import { setRsvp } from "../services/events/rsvp";
import {
	commentSchema,
	eventInputSchema,
	rangeQuerySchema,
	reasonSchema,
	rsvpSchema,
} from "../services/events/validation";
import { calendarRoutes, raidRoutes } from "./events/calendar";
import { actorOf, idParam, mustActor, viewSubject } from "./events/shared";
import { staffEventRoutes } from "./events/staff";

const commentIdParam = z.object({ commentId: objectId });

/** Comments: oldest first; poll for newer ones with the newest item's cursor. */
const commentsQuery = cursorQuerySchema.extend({
	limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** Load an event the viewer may see, else 404. */
async function viewableEvent(id: string, actor: ReturnType<typeof actorOf>) {
	const event = await loadEvent(id);
	if (!(event && canView(actor, event))) {
		throw notFound("Event not found");
	}
	return event;
}

export const eventsRoutes = new Hono<AppEnv>()
	.route("/calendar", calendarRoutes)
	.route("/raids", raidRoutes)

	/* ------------------------------ listings ------------------------------- */

	/** GET /api/events → { live, soon, now } (Live Now + Starting Soon). */
	.get(
		"/",
		describe({ summary: "Live Now and Starting Soon events" }),
		async (c) => c.json(await liveAndSoon(actorOf(c)))
	)

	/** GET /api/events/range?from&to&filter=all|going → { items } (≤ 100 days, ≤ 500 events). */
	.get("/range", validate("query", rangeQuerySchema), async (c) => {
		const { from, to, filter } = c.req.valid("query");
		return c.json({
			items: await eventsInRange(actorOf(c), from, to, filter),
		});
	})

	/** GET /api/events/mine → my root events incl. pending / deleted (paged). */
	.get("/mine", requireUser, validate("query", pageQuerySchema), async (c) =>
		c.json(await myEvents(mustActor(c), parsePage(c.req.valid("query"))))
	)

	/** GET /api/events/participated → events I responded to (paged). */
	.get(
		"/participated",
		requireUser,
		validate("query", pageQuerySchema),
		async (c) =>
			c.json(
				await participatedEvents(mustActor(c), parsePage(c.req.valid("query")))
			)
	)

	/** GET /api/events/admin?status=&q= → the staff list (./events/staff.ts). */
	.route("/admin", staffEventRoutes)

	/** GET /api/events/challenge-sets → options for the event form (staff). */
	.get("/challenge-sets", requireRole("mod"), async (c) =>
		c.json({
			items: await safely(() => integrations().challengeSets(), []),
		})
	)

	/** POST /api/events/preview { markdown } → { html } (pure; no key needed). */
	.post(
		"/preview",
		requireUser,
		rateLimit({ key: "events.preview", max: 60, windowMs: 60_000 }),
		validate("json", z.object({ markdown: z.string().max(50_000) })),
		async (c) =>
			c.json({
				html: await renderMarkdownWithTokens(c.req.valid("json").markdown),
			})
	)

	/* ------------------------------- comments ------------------------------ */

	/** DELETE /api/events/comments/:commentId (author or staff) */
	.delete(
		"/comments/:commentId",
		requireUser,
		idempotent(),
		validate("param", commentIdParam),
		async (c) => {
			const { commentId } = c.req.valid("param");
			const { byStaff } = await deleteComment(mustActor(c), commentId);
			if (byStaff) {
				await logStaffAction(
					staffActorOf(c),
					`deleted event comment ${commentId}`
				);
			}
			return c.json({ ok: true });
		}
	)

	/* -------------------------------- events ------------------------------- */

	/** POST /api/events → create (players' events start pending review). */
	.post(
		"/",
		describe({
			description:
				"Players' events start pending moderator review; staff events are public. Admins may create recurring series.",
			status: 201,
			summary: "Create an event",
		}),
		requireUser,
		rateLimit({ key: "events.create", max: 5, windowMs: 60 * 60_000 }),
		idempotent(),
		validate("json", eventInputSchema),
		async (c) => {
			const { event, childCount } = await createEvent(
				mustActor(c),
				c.req.valid("json")
			);
			// Discord "New Event" (legacy posted on every creation); never fails the request.
			announceNewEvent(event._id).catch((error: unknown) =>
				c.get("log").error(error as Error)
			);
			return c.json(
				{ childCount, id: String(event._id), pending: event.pending },
				201
			);
		}
	)

	/** GET /api/events/:id → detail (event, boosts, challenge, series, server, permissions). */
	.get("/:id", validate("param", idParam), async (c) => {
		const actor = actorOf(c);
		const event = await viewableEvent(c.req.valid("param").id, actor);
		const detail: EventDetail = await eventDetail(
			event,
			actor,
			renderContentMarkdown
		);
		return c.json(detail);
	})

	/** POST /api/events/:id/view → count a view (deduped per viewer per hour; no key needed). */
	.post(
		"/:id/view",
		rateLimit({
			by: "ip",
			key: "events.view",
			max: 120,
			store: "memory",
			windowMs: 60_000,
		}),
		validate("param", idParam),
		async (c) =>
			c.json({
				counted: await recordEventView(c.req.valid("param").id, viewSubject(c)),
			})
	)

	/** GET /api/events/:id/edit → form values of the series root (host or admin). */
	.get("/:id/edit", requireUser, validate("param", idParam), async (c) => {
		const actor = mustActor(c);
		const event = await loadEvent(c.req.valid("param").id);
		const root = event?.parentId
			? await loadEvent(String(event.parentId))
			: event;
		if (!root) {
			throw notFound("Event not found");
		}
		if (!canEdit(actor, root)) {
			throw forbidden("You cannot edit this event");
		}
		return c.json(await eventForEdit(root));
	})

	/** PATCH /api/events/:id → edit the series (host or admin). */
	.patch(
		"/:id",
		requireUser,
		rateLimit({ key: "events.update", max: 30, windowMs: 60 * 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", eventInputSchema),
		async (c) => {
			const updated = await updateEvent(
				mustActor(c),
				c.req.valid("param").id,
				c.req.valid("json")
			);
			return c.json({ id: String(updated._id), pending: updated.pending });
		}
	)

	/** PUT /api/events/:id/rsvp { response: "yes"|"maybe"|"no"|null } */
	.put(
		"/:id/rsvp",
		describe({ summary: "Set or clear my RSVP" }),
		requireUser,
		rateLimit({ key: "events.rsvp", max: 30, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", rsvpSchema),
		async (c) =>
			c.json(
				await setRsvp(
					mustActor(c),
					c.req.valid("param").id,
					c.req.valid("json").response
				)
			)
	)

	/**
	 * POST /api/events/:id/delete { reason, all }: the host deletes their own
	 * event (no reason needed); staff reject or remove someone else's with a
	 * reason of 3+ characters (400 REASON_REQUIRED), only below their own role
	 * unless root, and the service writes the staff log row.
	 */
	.post(
		"/:id/delete",
		requireUser,
		idempotent(),
		validate("param", idParam),
		validate("json", reasonSchema),
		async (c) =>
			c.json(
				await deleteEvent(
					mustActor(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)

	/** POST /api/events/:id/restore { all } (staff) */
	.post(
		"/:id/restore",
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", reasonSchema.pick({ all: true })),
		async (c) =>
			c.json(
				await restoreEvent(
					mustActor(c),
					c.req.valid("param").id,
					c.req.valid("json")
				)
			)
	)

	/** POST /api/events/:id/approve (staff) — approves the whole series, notifies host. */
	.post(
		"/:id/approve",
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		async (c) =>
			c.json(await approveEvent(mustActor(c), c.req.valid("param").id))
	)

	/** GET /api/events/:id/comments?cursor=&limit= → { items, nextCursor }, oldest first. */
	.get(
		"/:id/comments",
		validate("param", idParam),
		validate("query", commentsQuery),
		async (c) => {
			const actor = actorOf(c);
			const event = await viewableEvent(c.req.valid("param").id, actor);
			return c.json(
				await listComments(
					event,
					actor,
					c.req.valid("query"),
					renderContentMarkdown
				)
			);
		}
	)

	/** POST /api/events/:id/comments { message } */
	.post(
		"/:id/comments",
		describe({ status: 201 }),
		requireUser,
		rateLimit({ key: "events.comment", max: 6, windowMs: 60_000 }),
		idempotent(),
		validate("param", idParam),
		validate("json", commentSchema),
		async (c) => {
			const comment = await addComment(
				mustActor(c),
				c.req.valid("param").id,
				c.req.valid("json").message
			);
			return c.json({ id: String(comment._id) }, 201);
		}
	);
