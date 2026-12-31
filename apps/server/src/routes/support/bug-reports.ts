// Bug reports on the staff console (#1363; services/support/bug-reports.ts
// and bug-report-write.ts). Mounted at /api/support/admin by ../support.ts.
//
//   GET    /bug-reports?status&severity&area&reporter&issue&q&sort&cursor  mod
//   GET    /bug-reports/:number             mod    one bug report
//   POST   /bug-reports                     mod    log a bug for a player
//   PATCH  /bug-reports/:number             mod    edit (staff log)
//   DELETE /bug-reports/:number             admin  delete (staff log)
import {
	bugReportCreatedSchema,
	bugReportCreateInput,
	bugReportDeletedSchema,
	bugReportDetailSchema,
	bugReportListQuery,
	bugReportListResponse,
	bugReportUpdateInput,
} from "@hype/contracts/bug-reports";
import { Hono } from "hono";

import { type AppEnv, requireRole, validate } from "../../lib/http";
import { idempotent } from "../../lib/idempotency";
import { describe } from "../../lib/route-meta";
import {
	createBugReport,
	deleteBugReport,
	updateBugReport,
} from "../../services/support/bug-report-write";
import {
	getBugReport,
	listBugReports,
} from "../../services/support/bug-reports";
import { actorOf, numberParam } from "./shared";

const notFound = { code: "NOT_FOUND", status: 404 };
const badIssue = { code: "INVALID_ISSUE", status: 400 };

export const bugReportRoutes = new Hono<AppEnv>()
	.get(
		"/bug-reports",
		describe({
			errors: [{ code: "INVALID_CURSOR", status: 400 }],
			response: bugReportListResponse,
			summary:
				"Bug reports, newest first, with status, severity, area, reporter and linked issue filters",
		}),
		requireRole("mod"),
		validate("query", bugReportListQuery),
		async (c) => c.json(await listBugReports(c.req.valid("query")))
	)
	.get(
		"/bug-reports/:number",
		describe({
			errors: [notFound],
			response: bugReportDetailSchema,
			summary: "One bug report with its severity, area and linked issue",
		}),
		requireRole("mod"),
		validate("param", numberParam),
		async (c) => c.json(await getBugReport(c.req.valid("param").number))
	)
	.post(
		"/bug-reports",
		describe({
			errors: [notFound, badIssue],
			response: bugReportCreatedSchema,
			status: 201,
			summary: "Log a bug report for a player (staff log)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("json", bugReportCreateInput),
		async (c) =>
			c.json(await createBugReport(actorOf(c), c.req.valid("json")), 201)
	)
	.patch(
		"/bug-reports/:number",
		describe({
			errors: [notFound, badIssue, { code: "NEW_ANSWER", status: 409 }],
			response: bugReportDetailSchema,
			summary:
				"Edit a bug report: subject, description, category, severity, area, linked issue, status (staff log)",
		}),
		requireRole("mod"),
		idempotent(),
		validate("param", numberParam),
		validate("json", bugReportUpdateInput),
		async (c) =>
			c.json(
				await updateBugReport(
					c.req.valid("param").number,
					actorOf(c),
					c.req.valid("json")
				)
			)
	)
	.delete(
		"/bug-reports/:number",
		describe({
			errors: [notFound, { code: "REPORT_APPROVED", status: 409 }],
			response: bugReportDeletedSchema,
			summary:
				"Delete a bug report with its replies and files (admin, staff log)",
		}),
		requireRole("admin"),
		idempotent(),
		validate("param", numberParam),
		async (c) =>
			c.json(await deleteBugReport(c.req.valid("param").number, actorOf(c)))
	);
