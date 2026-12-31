// Bug reports on the staff console (#1363, #1629): what the Bug Report form,
// the in-game `!report` bug menu and the bug, map bug and exploit categories
// of the new-ticket form send in. They have records of their own, no support
// ticket, with their list and detail page at /admin/bug-reports. Shared by
// the API (/api/support/admin/bug-reports) and the staff console.
import { z } from "zod";
import {
	BUG_AREAS,
	BUG_REPORT_CATEGORIES,
	BUG_REPORT_ISSUE_FILTERS,
	BUG_REPORT_LIMITS,
	BUG_REPORT_SET_STATUSES,
	BUG_REPORT_SORTS,
	BUG_REPORT_STATUSES,
	BUG_SEVERITIES,
	BUG_UNSET,
} from "./bug-report-text";

// Without zod, for client bundles: ./bug-report-text.
export {
	BUG_AREA_LABELS,
	BUG_AREAS,
	BUG_ISSUES_REPO,
	BUG_REPORT_CATEGORIES,
	BUG_REPORT_ISSUE_FILTER_LABELS,
	BUG_REPORT_ISSUE_FILTERS,
	BUG_REPORT_LIMITS,
	BUG_REPORT_SET_STATUSES,
	BUG_REPORT_SORTS,
	BUG_REPORT_STATUS_LABELS,
	BUG_REPORT_STATUSES,
	BUG_REPORTS_PATH,
	BUG_SEVERITIES,
	BUG_SEVERITY_LABELS,
	BUG_UNSET,
	type BugArea,
	type BugReportCategory,
	type BugReportIssueFilter,
	type BugReportSetStatus,
	type BugReportSort,
	type BugReportStatus,
	type BugSeverity,
	bugIssueUrl,
	parseBugIssue,
} from "./bug-report-text";

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** GET /api/support/admin/bug-reports */
export const bugReportListQuery = z.object({
	area: z.enum([...BUG_AREAS, BUG_UNSET] as const).optional(),
	cursor: z.string().max(512).optional(),
	issue: z.enum(BUG_REPORT_ISSUE_FILTERS).optional(),
	limit: z.coerce
		.number()
		.int()
		.min(1)
		.max(100)
		.default(BUG_REPORT_LIMITS.page),
	/** Subject, category or #number. */
	q: z.string().trim().max(100).optional(),
	/** User id of the player who reported it. */
	reporter: z.string().regex(OBJECT_ID).optional(),
	severity: z.enum([...BUG_SEVERITIES, BUG_UNSET] as const).optional(),
	sort: z.enum(BUG_REPORT_SORTS).default("newest"),
	status: z.enum(BUG_REPORT_STATUSES).default("open"),
});
export type BugReportListQuery = z.input<typeof bugReportListQuery>;

const issueText = z.string().trim().max(BUG_REPORT_LIMITS.issue);

/** POST /api/support/admin/bug-reports: log a bug for a player. */
export const bugReportCreateInput = z.object({
	area: z.enum(BUG_AREAS).nullable().default(null),
	category: z.enum(BUG_REPORT_CATEGORIES).default("Bug Report"),
	/** Empty: the GitHub job files an issue as for any bug report. */
	issue: issueText.default(""),
	message: z.string().trim().min(1).max(BUG_REPORT_LIMITS.message),
	/** User id of the player it is logged for. */
	reporterId: z.string().regex(OBJECT_ID),
	severity: z.enum(BUG_SEVERITIES).nullable().default(null),
	subject: z.string().trim().min(1).max(BUG_REPORT_LIMITS.subject),
});
export type BugReportCreateInput = z.input<typeof bugReportCreateInput>;

/** PATCH /api/support/admin/bug-reports/:number: the fields sent change. */
export const bugReportUpdateInput = z.object({
	area: z.enum(BUG_AREAS).nullable().optional(),
	category: z.enum(BUG_REPORT_CATEGORIES).optional(),
	/** Empty: no linked issue (and the job does not file one). */
	issue: issueText.optional(),
	message: z.string().trim().min(1).max(BUG_REPORT_LIMITS.message).optional(),
	/**
	 * With status "closed": how many of the player's answers the page showed.
	 * With a newer one the edit is a 409 `NEW_ANSWER`; left out, nothing is
	 * checked.
	 */
	seen: z.number().int().min(0).optional(),
	severity: z.enum(BUG_SEVERITIES).nullable().optional(),
	status: z.enum(BUG_REPORT_SET_STATUSES).optional(),
	subject: z.string().trim().min(1).max(BUG_REPORT_LIMITS.subject).optional(),
});
export type BugReportUpdateInput = z.input<typeof bugReportUpdateInput>;

/** A player as the staff report lists name them (player reports too). */
export const reportPersonSchema = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string().nullable(),
});
export type BugReportPerson = z.infer<typeof reportPersonSchema>;

export const bugReportRowSchema = z.object({
	area: z.enum(BUG_AREAS).nullable(),
	category: z.string(),
	createdAt: z.string(),
	/** Linked titantf/titan issue; null = none yet. */
	issue: z.object({ number: z.number().int(), url: z.string() }).nullable(),
	lastReplyAt: z.string().nullable(),
	number: z.number().int(),
	replyCount: z.number().int(),
	reporter: reportPersonSchema,
	severity: z.enum(BUG_SEVERITIES).nullable(),
	/** Where it came from: site, discord, steam or game. */
	source: z.string(),
	/** Legacy ticket status: 0 Closed, 1 Open, 2 Support Reply, 3 User Reply. */
	status: z.number().int(),
	statusLabel: z.string(),
	subject: z.string(),
});
export type BugReportRow = z.infer<typeof bugReportRowSchema>;

export const bugReportListResponse = z.object({
	items: z.array(bugReportRowSchema),
	/** Pass as `cursor` for the next page; null = the last page. */
	nextCursor: z.string().nullable(),
	/** The player of the reporter filter, so the page can name them. */
	reporter: reportPersonSchema.nullable(),
});
export type BugReportListResponse = z.infer<typeof bugReportListResponse>;

export const bugReportDetailSchema = bugReportRowSchema.extend({
	/** Why the GitHub job did not file it ("staff": Don't file). */
	issueSkip: z.string().nullable(),
	/** The description as written (markdown), for the edit dialog. */
	message: z.string(),
});
export type BugReportDetail = z.infer<typeof bugReportDetailSchema>;

export const bugReportCreatedSchema = z.object({ number: z.number().int() });
export const bugReportDeletedSchema = z.object({ ok: z.literal(true) });
