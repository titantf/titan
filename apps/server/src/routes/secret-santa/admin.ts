// Staff side of Secret Santa, mounted at /api/secret-santa/admin. The tools
// sit on the event page itself (a staff panel), not in the admin console.
//
//   GET   /overview            mod    event, numbers per stage, editable times
//   GET   /grinches            mod    players banned for giving nothing
//   GET   /threads/:id         mod    a chat one of its members reported
//   POST  /bans/:id/lift       admin  lift a Secret Santa ban { reason }
//   POST  /events              root   create the event of a year { year, reason, times? }
//   PATCH /schedule            root   change stage times that have not passed { reason, times }
//   PATCH /minimum             root   change the per-item minimum { minItemValueCents, reason }
//   POST  /cancel              root   cancel; every wrapped parcel returns { reason }
import { staffReasonSchema } from "@hype/contracts/admin";
import type { SantaScheduleKey } from "@hype/contracts/secret-santa";
import { SANTA_SCHEDULE_KEYS } from "@hype/contracts/secret-santa";
import type { SantaStaffOverview } from "@hype/contracts/secret-santa-staff";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import type { AppEnv } from "../../lib/http";
import { requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import { staffThread } from "../../services/secret-santa/chat";
import {
	liftBan,
	listGrinches,
	staffCancel,
	staffCreateEvent,
	staffEditSchedule,
	staffOverview,
	staffSetMinimum,
} from "../../services/secret-santa/staff";
import { actorOf } from "../admin/shared";
import {
	cancelledSchema,
	createEventBody,
	grinchesSchema,
	idParam,
	minimumBody,
	okSchema,
	overviewSchema,
	scheduleBody,
	staffThreadSchema,
} from "./schemas";

const TAGS = ["secret-santa"];
const ok = { ok: true } as const;

/** The stage times present in a request body. */
function timesOf(
	body: Partial<Record<SantaScheduleKey, Date | undefined>>
): Partial<Record<SantaScheduleKey, Date>> {
	const out: Partial<Record<SantaScheduleKey, Date>> = {};
	for (const key of SANTA_SCHEDULE_KEYS) {
		const value = body[key];
		if (value) {
			out[key] = value;
		}
	}
	return out;
}

export const santaAdminRoutes = new Hono<AppEnv>()
	.use(requireRole("mod"))
	.get(
		"/overview",
		describe({
			response: overviewSchema,
			summary: "Secret Santa staff overview: numbers and editable times",
			tags: TAGS,
		}),
		async (c) => {
			const body: SantaStaffOverview = await staffOverview(new Date());
			return c.json(body);
		}
	)
	.get(
		"/grinches",
		describe({
			response: grinchesSchema,
			summary: "Players banned from Secret Santa for giving nothing",
			tags: TAGS,
		}),
		validate("query", pageQuerySchema),
		async (c) => c.json(await listGrinches(parsePage(c.req.valid("query"))))
	)
	.get(
		"/threads/:id",
		describe({
			errors: [
				{ code: "THREAD_NOT_FOUND", status: 404 },
				{ code: "THREAD_NOT_REPORTED", status: 403 },
			],
			response: staffThreadSchema,
			summary: "Read a reported Secret Santa chat",
			tags: TAGS,
		}),
		validate("param", idParam),
		async (c) => c.json(await staffThread(c.req.valid("param").id))
	)
	.post(
		"/bans/:id/lift",
		describe({
			errors: [{ code: "BAN_NOT_FOUND", status: 404 }],
			response: okSchema,
			summary: "Lift a Secret Santa ban (admin)",
			tags: TAGS,
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) => {
			await liftBan(
				actorOf(c),
				c.req.valid("param").id,
				c.req.valid("json").reason,
				new Date()
			);
			return c.json(ok);
		}
	)
	.post(
		"/events",
		describe({
			errors: [
				{ code: "EVENT_EXISTS", status: 409 },
				{ code: "SCHEDULE_ORDER", status: 400 },
			],
			response: okSchema,
			status: 201,
			summary: "Create the Secret Santa event of a year (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		idempotent(),
		validate("json", createEventBody),
		async (c) => {
			const { reason, year, ...times } = c.req.valid("json");
			await staffCreateEvent(actorOf(c), year, timesOf(times), reason);
			return c.json(ok, 201);
		}
	)
	.patch(
		"/schedule",
		describe({
			errors: [
				{ code: "STAGE_STARTED", status: 409 },
				{ code: "STAGE_IN_PAST", status: 400 },
				{ code: "SCHEDULE_ORDER", status: 400 },
			],
			response: okSchema,
			summary: "Change Secret Santa stage times that have not passed (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		idempotent(),
		validate("json", scheduleBody),
		async (c) => {
			const { reason, ...times } = c.req.valid("json");
			await staffEditSchedule(actorOf(c), timesOf(times), reason, new Date());
			return c.json(ok);
		}
	)
	.patch(
		"/minimum",
		describe({
			errors: [
				{ code: "MINIMUM_ONLY_DOWN", status: 409 },
				{ code: "GIFT_CLOSED", status: 409 },
			],
			response: okSchema,
			summary: "Change the per-item minimum of the event (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		idempotent(),
		validate("json", minimumBody),
		async (c) => {
			const { minItemValueCents, reason } = c.req.valid("json");
			await staffSetMinimum(actorOf(c), minItemValueCents, reason, new Date());
			return c.json(ok);
		}
	)
	.post(
		"/cancel",
		describe({
			errors: [
				{ code: "EVENT_CANCELLED", status: 409 },
				{ code: "TOO_LATE", status: 409 },
			],
			response: cancelledSchema,
			summary: "Cancel the event; every wrapped parcel returns (root)",
			tags: TAGS,
		}),
		requireRole("root"),
		idempotent(),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await staffCancel(actorOf(c), c.req.valid("json").reason, new Date())
			)
	);
