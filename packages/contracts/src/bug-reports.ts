// Bug reports on the staff console (#1363): the support tickets of the Bugs
// category group (the Bug Report form, the in-game `!report` bug menu, the bug
// categories of the new-ticket form), with their own list and detail page at
// /admin/bug-reports instead of the Support tickets queue. Shared by
// the API (/api/support/admin/bug-reports) and the staff console.
import { z } from "zod";

/** The admin section that holds bug reports. */
export const BUG_REPORTS_PATH = "/admin/bug-reports";

/**
 * Categories of the Bugs group (the server's category registry; a test keeps
 * the two equal). Map bugs are map work and stay in the Maps queue.
 */
export const BUG_REPORT_CATEGORIES = [
	"Bug Report",
	"General Bug",
	"Website Bug",
	"Forum Bug",
	"Mann vs Machine Bug",
	"Server Bug",
	"Gamemode Bug",
	"Item/Loot Bug",
	"Quest Bug",
	"Item Bug",
] as const;
export type BugReportCategory = (typeof BUG_REPORT_CATEGORIES)[number];

/** How bad a bug is, set by staff; absent until someone triages it. */
export const BUG_SEVERITIES = ["low", "medium", "high", "critical"] as const;
export type BugSeverity = (typeof BUG_SEVERITIES)[number];
export const BUG_SEVERITY_LABELS: Record<BugSeverity, string> = {
	critical: "Critical",
	high: "High",
	low: "Low",
	medium: "Medium",
};

/** Part of Titan a bug is in, set by staff; absent until someone triages it. */
export const BUG_AREAS = [
	"website",
	"forum",
	"discord",
	"servers",
	"gamemodes",
	"mvm",
	"items",
	"quests",
	"other",
] as const;
export type BugArea = (typeof BUG_AREAS)[number];
export const BUG_AREA_LABELS: Record<BugArea, string> = {
	discord: "Discord",
	forum: "Forum",
	gamemodes: "Gamemodes",
	items: "Items and loot",
	mvm: "Mann vs Machine",
	other: "Other",
	quests: "Contracts",
	servers: "Game servers",
	website: "Website",
};

/**
 * Status filter of the list. Open = anything not closed (the default);
 * Needs reply = Open + User Reply; Waiting on player = Support Reply.
 */
export const BUG_REPORT_STATUSES = [
	"open",
	"needs-reply",
	"waiting",
	"closed",
	"all",
] as const;
export type BugReportStatus = (typeof BUG_REPORT_STATUSES)[number];
export const BUG_REPORT_STATUS_LABELS: Record<BugReportStatus, string> = {
	all: "All",
	closed: "Closed",
	"needs-reply": "Needs reply",
	open: "Open",
	waiting: "Waiting on player",
};

/** What the edit dialog may set the status to. */
export const BUG_REPORT_SET_STATUSES = ["open", "waiting", "closed"] as const;
export type BugReportSetStatus = (typeof BUG_REPORT_SET_STATUSES)[number];

/** Linked GitHub issue filter: with one, or without. */
export const BUG_REPORT_ISSUE_FILTERS = ["linked", "none"] as const;
export type BugReportIssueFilter = (typeof BUG_REPORT_ISSUE_FILTERS)[number];
export const BUG_REPORT_ISSUE_FILTER_LABELS: Record<
	BugReportIssueFilter,
	string
> = {
	linked: "Has an issue",
	none: "No issue",
};

/** "Unset" in the severity and area filters. */
export const BUG_UNSET = "unset";

export const BUG_REPORT_SORTS = ["newest", "oldest"] as const;
export type BugReportSort = (typeof BUG_REPORT_SORTS)[number];

export const BUG_REPORT_LIMITS = {
	/** GitHub issue box: a number, #number or an issue link. */
	issue: 200,
	message: 8000,
	/** Rows a page of the list holds. */
	page: 25,
	subject: 150,
} as const;

/** The code repository bug reports become issues of. */
export const BUG_ISSUES_REPO = "titantf/titan";
export const bugIssueUrl = (issue: number) =>
	`https://github.com/${BUG_ISSUES_REPO}/issues/${issue}`;

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const ISSUE_NUMBER = /^#?(\d{1,7})$/;
const ISSUE_URL =
	/^(?:https?:\/\/)?(?:www\.)?github\.com\/titantf\/titan\/issues\/(\d{1,7})(?:[/?#].*)?$/i;

/**
 * Issue number of what staff typed: `123`, `#123` or a titantf/titan issue
 * link. Null for anything else (another repo, a pull request, words).
 */
export function parseBugIssue(text: string): number | null {
	const value = text.trim();
	const match = ISSUE_NUMBER.exec(value) ?? ISSUE_URL.exec(value);
	const issue = match ? Number(match[1]) : 0;
	return issue > 0 ? issue : null;
}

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
	severity: z.enum(BUG_SEVERITIES).nullable().optional(),
	status: z.enum(BUG_REPORT_SET_STATUSES).optional(),
	subject: z.string().trim().min(1).max(BUG_REPORT_LIMITS.subject).optional(),
});
export type BugReportUpdateInput = z.input<typeof bugReportUpdateInput>;

const person = z.object({
	avatar: z.string(),
	id: z.string(),
	name: z.string(),
	steamId: z.string().nullable(),
});
export type BugReportPerson = z.infer<typeof person>;

export const bugReportRowSchema = z.object({
	area: z.enum(BUG_AREAS).nullable(),
	category: z.string(),
	createdAt: z.string(),
	/** Linked titantf/titan issue; null = none yet. */
	issue: z.object({ number: z.number().int(), url: z.string() }).nullable(),
	lastReplyAt: z.string().nullable(),
	number: z.number().int(),
	replyCount: z.number().int(),
	reporter: person,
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
	reporter: person.nullable(),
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
