// Player and content reports on the staff console (#1629): what the report
// form, the Report buttons on posts, comments, threads, contracts and trades,
// the behaviour categories of the new-ticket form and the in-game `!report`
// menu send in. They have records of their own, no support ticket, with their
// list and detail page at /admin/reports. Shared by the API
// (/api/support/admin/reports) and the staff console. Statuses and sorting
// are the ones of the bug reports (./bug-reports.ts).
import { z } from "zod";

import { reportBanSchema, reportedSchema } from "./admin-report-player";
import {
	BUG_REPORT_LIMITS,
	BUG_REPORT_SET_STATUSES,
	BUG_REPORT_SORTS,
	BUG_REPORT_STATUSES,
	reportPersonSchema,
} from "./bug-reports";
import { CONTENT_REPORT_TYPES } from "./support";

/** The admin section that holds player and content reports. */
export const REPORTS_PATH = "/admin/reports";

/**
 * Categories of the reports group (the server's category registry; a test
 * keeps the two equal).
 */
export const REPORT_CATEGORIES = [
	"Player Report",
	"Cheating",
	"Griefing",
	"Harrassment",
	"Spam",
	"Abusive Chat",
	"Abuse of Power",
	"Report Post",
	"Report Comment",
	"Report Thread",
	"Report Contract",
	"Report Trade Post",
	"Report Trade",
	"Report Profile Theme",
	"Report Profile Design",
	"Report Message",
	"Report Picture",
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number];

export const REPORT_LIMITS = {
	message: BUG_REPORT_LIMITS.message,
	/** Rows a page of the list holds. */
	page: BUG_REPORT_LIMITS.page,
	/** In-game name of the reported player. */
	player: 64,
	subject: BUG_REPORT_LIMITS.subject,
} as const;

const OBJECT_ID = /^[a-f0-9]{24}$/i;

/** GET /api/support/admin/reports */
export const reportListQuery = z.object({
	category: z.enum(REPORT_CATEGORIES).optional(),
	cursor: z.string().max(512).optional(),
	limit: z.coerce.number().int().min(1).max(100).default(REPORT_LIMITS.page),
	/** Subject, category or #number. */
	q: z.string().trim().max(100).optional(),
	/** User id of the player who reported it. */
	reporter: z.string().regex(OBJECT_ID).optional(),
	sort: z.enum(BUG_REPORT_SORTS).default("newest"),
	status: z.enum(BUG_REPORT_STATUSES).default("open"),
});
export type ReportListQuery = z.input<typeof reportListQuery>;

/** POST /api/support/admin/reports: log a report for a player. */
export const reportCreateInput = z.object({
	category: z.enum(REPORT_CATEGORIES).default("Player Report"),
	message: z.string().trim().min(1).max(REPORT_LIMITS.message),
	/** In-game name of the reported player; empty: not about one player. */
	player: z.string().trim().max(REPORT_LIMITS.player).default(""),
	/** User id of the player it is logged for. */
	reporterId: z.string().regex(OBJECT_ID),
	subject: z.string().trim().min(1).max(REPORT_LIMITS.subject),
});
export type ReportCreateInput = z.input<typeof reportCreateInput>;

/** PATCH /api/support/admin/reports/:number: the fields sent change. */
export const reportUpdateInput = z.object({
	category: z.enum(REPORT_CATEGORIES).optional(),
	message: z.string().trim().min(1).max(REPORT_LIMITS.message).optional(),
	/**
	 * With status "closed": how many of the player's answers the page showed.
	 * With a newer one the edit is a 409 `NEW_ANSWER`; left out, nothing is
	 * checked.
	 */
	seen: z.number().int().min(0).optional(),
	status: z.enum(BUG_REPORT_SET_STATUSES).optional(),
	subject: z.string().trim().min(1).max(REPORT_LIMITS.subject).optional(),
});
export type ReportUpdateInput = z.input<typeof reportUpdateInput>;

export const reportRowSchema = z.object({
	/** What it is about: a player by name, or a post, comment, thread… by id. */
	about: z
		.object({
			id: z.string(),
			/** The reported player, when the report names one by Steam ID (#2061). */
			steamId: z.string().optional(),
			type: z.string(),
		})
		.nullable(),
	category: z.string(),
	createdAt: z.string(),
	lastReplyAt: z.string().nullable(),
	number: z.number().int(),
	replyCount: z.number().int(),
	reporter: reportPersonSchema,
	/** Where it came from: site, discord, steam or game. */
	source: z.string(),
	/** Legacy ticket status: 0 Closed, 1 Open, 2 Support Reply, 3 User Reply. */
	status: z.number().int(),
	statusLabel: z.string(),
	subject: z.string(),
});
export type ReportRow = z.infer<typeof reportRowSchema>;

export const reportListResponse = z.object({
	items: z.array(reportRowSchema),
	/** Pass as `cursor` for the next page; null = the last page. */
	nextCursor: z.string().nullable(),
	/** The player of the reporter filter, so the page can name them. */
	reporter: reportPersonSchema.nullable(),
});
export type ReportListResponse = z.infer<typeof reportListResponse>;

const personRef = z.object({ id: z.string(), name: z.string() });

/**
 * One reported piece of content as staff see it, also when it was removed.
 * `can`, `state` and the removal fields are those of the staff lists
 * (./staff-content.ts).
 */
export const reportedItemSchema = z.object({
	/** Who wrote it; null for posts made by the site. */
	author: personRef
		.extend({
			avatar: z.string(),
			role: z.enum(["user", "mod", "admin", "root"]),
			steamId: z.string(),
		})
		.nullable(),
	can: z.object({ remove: z.boolean(), restore: z.boolean() }),
	createdAt: z.string(),
	/**
	 * When its text was last changed, a quick fix too. Not there when it never
	 * was, or for a kind without an edit history.
	 */
	editedAt: z.string().optional(),
	/** Where it is on the site; null when staff cannot open it. */
	href: z.string().nullable(),
	id: z.string(),
	/** A gallery picture, for staff to look at (#2062). */
	picture: z
		.object({
			height: z.number().int(),
			/** The stored picture; of a video, its still. */
			url: z.string(),
			/** The video file. */
			video: z.string().optional(),
			width: z.number().int(),
		})
		.optional(),
	removalReason: z.string().nullable(),
	removedAt: z.string().nullable(),
	removedBy: personRef.nullable(),
	/**
	 * The staff list whose routes remove and restore it: /admin/posts (post,
	 * comment, wall) or /admin/forum (thread, reply). Null for other kinds.
	 */
	staffKind: z.enum(["post", "comment", "wall", "thread", "reply"]).nullable(),
	state: z.enum(["visible", "removedByAuthor", "removedByStaff"]),
	/** Its own state in words (a contract, a trade post, a trade), or null. */
	status: z.string().nullable(),
	/** As typed, plain text; null for what has no text (a profile theme). */
	text: z.string().nullable(),
	/** Name of the contract or theme, title of the thread, the rating given. */
	title: z.string().nullable(),
});
export type ReportedItem = z.infer<typeof reportedItemSchema>;

export const reportedContentSchema = z.object({
	/** Null when it no longer exists. */
	item: reportedItemSchema.nullable(),
	/** Open reports about the same content, without this one. */
	otherOpenReports: z.number().int().min(0),
	type: z.enum(CONTENT_REPORT_TYPES),
});
export type ReportedContent = z.infer<typeof reportedContentSchema>;

export const reportDetailSchema = reportRowSchema.extend({
	/** Bans given from it, newest first (older API builds omit it). */
	bans: z.array(reportBanSchema).optional(),
	/** The post, comment, thread… it is about; null for reports of a player. */
	content: reportedContentSchema.nullable(),
	/** The report as written (markdown), for the edit dialog. */
	message: z.string(),
	/** The player it is about; null for a post of the site (#2066). */
	reported: reportedSchema.nullable().optional(),
});
export type ReportDetail = z.infer<typeof reportDetailSchema>;

export const reportCreatedSchema = z.object({ number: z.number().int() });
export const reportDeletedSchema = z.object({ ok: z.literal(true) });
