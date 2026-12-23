// The Staff view of a staff member's profile (#1333). Mounted at /api/admin
// by ../admin.ts.
//
//   GET /staff-profile/:userId?timezone=             mod   Team level, 30-day numbers, Team XP by week, time on servers (+ follow ups for root)
//   GET /staff-profile/:userId/actions?type=&cursor= mod   their staff actions, newest first, 20 a page
//
// Only staff see it: every viewer must be mod or up (a staff member looking at
// their own profile is staff too), and only current staff have the view (404
// for anyone else). The follow ups asked of them are for root only.
import { ADMIN_RANKS, ADMIN_XP_SOURCES } from "@hype/contracts/admin-xp";
import {
	STAFF_ACTION_FILTERS,
	STAFF_FOLLOWUP_STATES,
} from "@hype/contracts/staff-profile";
import { Hono } from "hono";
import { z } from "zod";

import {
	type AppEnv,
	notFound,
	objectId,
	rateLimit,
	requireRole,
	validate,
} from "../../lib/http";
import { describe } from "../../lib/route-meta";
import { staffActionsOf } from "../../services/admin-xp/staff-actions";
import {
	findStaffMember,
	staffProfileOf,
} from "../../services/admin-xp/staff-profile";
import { timezoneQuery } from "../../services/core/zone-days";
import { isRoot } from "./shared";

const periodSchema = z.object({
	previous: z.number(),
	value: z.number(),
});

const sourceTotalSchema = z.object({
	count: z.number().int(),
	source: z.enum(ADMIN_XP_SOURCES),
	xp: z.number().int(),
});

const followupRowSchema = z.object({
	createdAt: z.string(),
	explanation: z.string(),
	id: z.string(),
	message: z.string(),
	state: z.enum(STAFF_FOLLOWUP_STATES),
	status: z.string(),
	where: z.string(),
});

const staffProfileSchema = z.object({
	counts: z.object({
		actions: periodSchema,
		appeals: periodSchema,
		serverHours: periodSchema,
		tickets: periodSchema,
	}),
	followups: z
		.object({
			counts: z.object({
				asked: z.number().int(),
				reviewed: z.number().int(),
				written: z.number().int(),
			}),
			rows: z.array(followupRowSchema),
		})
		.optional(),
	lastActionAt: z.string().nullable(),
	role: z.string(),
	serverHoursDaily: z.array(z.object({ day: z.string(), hours: z.number() })),
	sources: z.array(sourceTotalSchema),
	staffSince: z.string().nullable(),
	summary: z.object({
		bySource: z.array(sourceTotalSchema),
		level: z.number().int(),
		name: z.string(),
		nextLevelXp: z.number().int(),
		rank: z.enum(ADMIN_RANKS),
		rankName: z.string(),
		steamId: z.string().nullable(),
		today: z.object({ cap: z.number().int(), xp: z.number().int() }),
		userId: z.string(),
		xp: z.number().int(),
	}),
	topServers: z.array(z.object({ hours: z.number(), name: z.string() })),
	weekly: z.array(
		z.object({
			week: z.string(),
			xp: z.object({
				appeals: z.number().int(),
				bans: z.number().int(),
				events: z.number().int(),
				other: z.number().int(),
				tickets: z.number().int(),
				time: z.number().int(),
			}),
		})
	),
});

const actionPageSchema = z.object({
	items: z.array(
		z.object({
			createdAt: z.string(),
			href: z.string().nullable(),
			id: z.string(),
			reason: z.string(),
			revoked: z.boolean(),
			source: z.enum(ADMIN_XP_SOURCES),
			target: z
				.object({
					avatar: z.string(),
					name: z.string(),
					steamId: z.string().nullable(),
					userId: z.string().nullable(),
				})
				.nullable(),
			where: z.string(),
		})
	),
	nextCursor: z.string().nullable(),
});

const readLimit = rateLimit({
	key: "admin.staff-profile",
	max: 240,
	store: "memory",
	windowMs: 60_000,
});

const STAFF_NOT_FOUND = "Staff member not found";

export const staffProfileRoutes = new Hono<AppEnv>()
	.get(
		"/staff-profile/:userId",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: staffProfileSchema,
			summary: "A staff member's Staff view: Team level, numbers and time",
		}),
		requireRole("mod"),
		readLimit,
		validate("param", z.object({ userId: objectId })),
		validate("query", z.object({ timezone: timezoneQuery })),
		async (c) => {
			const body = await staffProfileOf(c.req.valid("param").userId, {
				root: isRoot(c),
				timezone: c.req.valid("query").timezone,
			});
			if (!body) {
				throw notFound(STAFF_NOT_FOUND);
			}
			return c.json(body);
		}
	)
	.get(
		"/staff-profile/:userId/actions",
		describe({
			errors: [{ code: "NOT_FOUND", status: 404 }],
			response: actionPageSchema,
			summary: "A staff member's recent staff actions, newest first",
		}),
		requireRole("mod"),
		readLimit,
		validate("param", z.object({ userId: objectId })),
		validate(
			"query",
			z.object({
				cursor: z.string().max(64).optional(),
				type: z.enum(STAFF_ACTION_FILTERS).optional(),
			})
		),
		async (c) => {
			const staff = await findStaffMember(c.req.valid("param").userId);
			if (!staff) {
				throw notFound(STAFF_NOT_FOUND);
			}
			const { cursor, type } = c.req.valid("query");
			return c.json(await staffActionsOf(staff._id, { cursor, type }));
		}
	);
