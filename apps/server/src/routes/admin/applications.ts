// Staff applications in the staff console (/admin/applications, #1363):
// moderator, admin, Hero and card designer applications, out of the Support
// tickets list, each with the applicant's eligibility (#500). Mounted at
// /api/admin by ../admin.ts. Accepting a card designer stays POST
// /api/support/admin/tickets/:number/card-designer/accept (it gives the title).
//
//   GET    /applications?role&status&applicant&date&eligibility&cursor  mod  newest first
//   POST   /applications                    mod    add one on an applicant's behalf (staff log)
//   GET    /applications/by-ticket/:number  mod    the application of a conversation number (old links)
//   GET    /applications/:id                mod    one, with eligibility and answers
//   PATCH  /applications/:id                mod    edit (staff log)
//   DELETE /applications/:id                admin  delete, with a reason (staff log)
import { staffReasonSchema } from "@hype/contracts/admin";
import {
	APPLICATION_DATE_FILTERS,
	APPLICATION_ELIGIBILITY_FILTERS,
	APPLICATION_ROLE_FILTERS,
	APPLICATION_STATUS_FILTERS,
	applicationByTicketSchema,
	applicationCreateSchema,
	applicationDetailSchema,
	applicationListResponse,
	applicationUpdateSchema,
} from "@hype/contracts/admin-applications";
import { Hono } from "hono";
import { z } from "zod";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	ALREADY_DECIDED,
	createApplication,
	deleteApplication,
	OWN_APPLICATION,
	updateApplication,
} from "../../services/support/submissions/application-admin";
import {
	applicationOfTicket,
	getApplication,
	listApplications,
} from "../../services/support/submissions/application-list";
import { actorOf, idParam } from "./shared";

const listQuery = z.object({
	/** Name or SteamID of the applicant. */
	applicant: z.string().trim().max(64).optional(),
	cursor: z.string().max(512).optional(),
	date: z.enum(APPLICATION_DATE_FILTERS).default("all"),
	eligibility: z.enum(APPLICATION_ELIGIBILITY_FILTERS).default("all"),
	limit: z.coerce.number().int().min(1).max(100).default(30),
	/** The position applied for. */
	role: z.enum(APPLICATION_ROLE_FILTERS).default("all"),
	status: z.enum(APPLICATION_STATUS_FILTERS).default("all"),
});

const ticketParam = z.object({
	number: z.coerce.number().int().positive(),
});

const NOT_FOUND = { code: "NOT_FOUND", status: 404 } as const;

export const applicationAdminRoutes = new Hono<AppEnv>()
	.get(
		"/applications",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: applicationListResponse,
			summary: "Staff applications, newest first, by the list's filters",
		}),
		requireRole("mod"),
		validate("query", listQuery),
		async (c) => c.json(await listApplications(c.req.valid("query")))
	)
	.post(
		"/applications",
		describe({
			errors: [NOT_FOUND, OWN_APPLICATION],
			response: applicationDetailSchema,
			status: 201,
			summary:
				"Add a staff application on an applicant's behalf; opens their conversation (logged)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("json", applicationCreateSchema),
		async (c) =>
			c.json(await createApplication(actorOf(c), c.req.valid("json")), 201)
	)
	.get(
		"/applications/by-ticket/:number",
		describe({
			errors: [NOT_FOUND],
			response: applicationByTicketSchema,
			summary:
				"The staff application of a conversation number (old ticket links)",
		}),
		requireRole("mod"),
		validate("param", ticketParam),
		async (c) => c.json(await applicationOfTicket(c.req.valid("param").number))
	)
	.get(
		"/applications/:id",
		describe({
			errors: [NOT_FOUND],
			response: applicationDetailSchema,
			summary: "One staff application with eligibility and answers",
		}),
		requireRole("mod"),
		validate("param", idParam),
		async (c) => c.json(await getApplication(c.req.valid("param").id))
	)
	.patch(
		"/applications/:id",
		describe({
			errors: [
				NOT_FOUND,
				OWN_APPLICATION,
				ALREADY_DECIDED,
				{ code: "NOT_A_CANDIDACY", status: 400 },
			],
			response: applicationDetailSchema,
			summary: "Edit a staff application (logged)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", idParam),
		validate("json", applicationUpdateSchema),
		async (c) =>
			c.json(
				await updateApplication(
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/applications/:id",
		describe({
			errors: [NOT_FOUND, OWN_APPLICATION],
			response: z.object({ ok: z.literal(true) }),
			summary:
				"Delete a staff application; its conversation stays, closed (logged)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", idParam),
		validate("json", staffReasonSchema),
		async (c) =>
			c.json(
				await deleteApplication(
					c.req.valid("param").id,
					actorOf(c),
					c.req.valid("json").reason
				)
			)
	);
