// Staff events list, mounted at /api/events/admin (mod and up). The moderation
// actions (approve, delete, restore) stay on /api/events/:id in ../events.ts.
import {
	STAFF_EVENT_SORTS,
	type StaffEventList,
} from "@hype/contracts/staff-events-news";
import { pageQuerySchema, parsePage } from "@hype/db/lib/pagination";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, objectId, requireRole, validate } from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { staffEvents } from "../../services/events/staff-list";
import { eventFeeAdminRoutes } from "./fee";
import { mustActor } from "./shared";

const STATUSES = ["pending", "upcoming", "past", "deleted", "all"] as const;

const listQuery = pageQuerySchema.extend({
	/** Only events hosted by this user. */
	host: objectId.optional(),
	/** Title search (literal, case-insensitive). */
	q: z.string().trim().max(120).optional(),
	/** `1`: only repeating events. */
	series: z.enum(["0", "1"]).optional(),
	/** Left out: soonest for pending and upcoming, latest for past and all, newest for deleted. */
	sort: z.enum(STAFF_EVENT_SORTS).optional(),
	/** `auto`: pending when there is any, otherwise upcoming. */
	status: z.enum([...STATUSES, "auto"]).default("pending"),
});

const count = z.number().int();
const isoDate = z.string();
const hostSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string(),
});

const rowSchema = z.object({
	allDay: z.boolean(),
	banner: z.string(),
	canEdit: z.boolean(),
	canRemove: z.boolean(),
	counts: z.object({ maybe: count, no: count, yes: count }),
	createdAt: isoDate,
	deleted: z.boolean(),
	endAt: isoDate.nullable(),
	host: hostSchema.nullable(),
	id: z.string(),
	pending: z.boolean(),
	remarks: z.string(),
	reviewedAt: isoDate.nullable(),
	reviewedBy: z.object({ id: z.string(), name: z.string() }).nullable(),
	series: z
		.object({
			dates: count,
			interval: z.enum(["day", "week", "month", "year"]),
			next: z
				.object({
					endAt: isoDate.nullable(),
					id: z.string(),
					startAt: isoDate,
				})
				.nullable(),
			upcoming: count,
		})
		.nullable(),
	startAt: isoDate,
	state: z.enum(["pending", "upcoming", "live", "past", "removed"]),
	title: z.string(),
	version: isoDate.optional(),
});

const listResponse = z.object({
	counts: z.object({
		all: count,
		deleted: count,
		past: count,
		pending: count,
		upcoming: count,
	}),
	host: hostSchema.nullable(),
	items: z.array(rowSchema),
	limit: count,
	page: count,
	pages: count,
	sort: z.enum(STAFF_EVENT_SORTS),
	status: z.enum(STATUSES),
	total: count,
});

export const staffEventRoutes = new Hono<AppEnv>()
	/** GET, PUT /api/events/admin/fee → the gem price of a new event (./fee.ts). */
	.route("/fee", eventFeeAdminRoutes)

	/**
	 * GET /api/events/admin?status=pending|upcoming|past|deleted|all|auto
	 *   &q=&sort=soonest|latest|newest|going&series=1&host=<user id>&page=&limit=
	 * → single events and series roots with counts per status.
	 */
	.get(
		"/",
		describe({
			description:
				"Single events and series roots (one row per series). `upcoming` holds what has not ended, a series while any of its dates is ahead; `past` the rest of the public events. `auto` lists `pending` when there is any, otherwise `upcoming`. `sort`: `soonest` and `latest` by start, `newest` by submission, `going` by RSVPs; left out, each status has its own default, returned as `sort`. `counts` follow the title search `q` and the `series` and `host` filters.",
			response: listResponse,
			summary: "Staff events list",
		}),
		requireRole("mod"),
		validate("query", listQuery),
		async (c) => {
			const { host, q, series, sort, status, ...page } = c.req.valid("query");
			const list: StaffEventList = await staffEvents(
				mustActor(c),
				{ host, q, series: series === "1", sort, status },
				parsePage(page)
			);
			return c.json(list);
		}
	);
