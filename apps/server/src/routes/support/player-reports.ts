// Player and content reports on the staff console (#1629;
// services/support/player-reports.ts and player-report-write.ts). Mounted at
// /api/support/admin by ../support.ts.
//
//   GET    /reports?status&category&reporter&q&sort&cursor  mod
//   GET    /reports/:number             mod    one report, what it is about
//   POST   /reports                     mod    log a report for a player
//   PATCH  /reports/:number             mod    edit (staff log)
//   DELETE /reports/:number             admin  delete (staff log)
import {
	reportCreatedSchema,
	reportCreateInput,
	reportDeletedSchema,
	reportDetailSchema,
	reportListQuery,
	reportListResponse,
	reportUpdateInput,
} from "@hype/contracts/admin-reports";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createReport,
	deleteReport,
	updateReport,
} from "../../services/support/player-report-write";
import { getReport, listReports } from "../../services/support/player-reports";
import { actorOf, numberParam } from "./shared";

const notFound = { code: "NOT_FOUND", status: 404 };

export const playerReportRoutes = new Hono<AppEnv>()
	.get(
		"/reports",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: reportListResponse,
			summary:
				"Player and content reports, newest first, with status, category and reporter filters",
		}),
		requireRole("mod"),
		validate("query", reportListQuery),
		async (c) => c.json(await listReports(c.req.valid("query")))
	)
	.get(
		"/reports/:number",
		describe({
			errors: [notFound],
			response: reportDetailSchema,
			summary: "One player or content report, with the reported content",
		}),
		requireRole("mod"),
		validate("param", numberParam),
		async (c) =>
			c.json(await getReport(c.req.valid("param").number, actorOf(c)))
	)
	.post(
		"/reports",
		describe({
			errors: [notFound],
			response: reportCreatedSchema,
			status: 201,
			summary: "Log a report for a player (staff log)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("json", reportCreateInput),
		async (c) =>
			c.json(await createReport(actorOf(c), c.req.valid("json")), 201)
	)
	.patch(
		"/reports/:number",
		describe({
			errors: [notFound, { code: "NEW_ANSWER", status: 409 }],
			response: reportDetailSchema,
			summary: "Edit a report: subject, text, category, status (staff log)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		validate("json", reportUpdateInput),
		async (c) =>
			c.json(
				await updateReport(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/reports/:number",
		describe({
			errors: [notFound, { code: "REPORT_APPROVED", status: 409 }],
			response: reportDeletedSchema,
			summary: "Delete a report with its replies and files (admin, staff log)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await deleteReport(c.req.valid("param").number, actorOf(c)))
	);
