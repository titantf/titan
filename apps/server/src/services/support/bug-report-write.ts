// Bug reports on the staff console (#1363), write side: staff log a bug for a
// player, edit one (subject, description, category, severity, area, linked
// GitHub issue, status) and delete one. Every change is written to the staff
// log. Read side and filters: ./bug-reports.ts.
//
//   POST   /api/support/admin/bug-reports           mod    log a bug for a player
//   PATCH  /api/support/admin/bug-reports/:number   mod    edit
//   DELETE /api/support/admin/bug-reports/:number   admin  delete (replies too)
import {
	BUG_AREA_LABELS,
	BUG_SEVERITY_LABELS,
	type BugReportCreateInput,
	type BugReportDetail,
	type BugReportUpdateInput,
	bugIssueUrl,
	parseBugIssue,
} from "@hype/contracts/bug-reports";
import {
	BugReportMessageModel,
	BugReportModel,
	SupportRelayModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { adminXpReportsReopened } from "../admin-xp/hooks-site";
import { findGrant } from "../reward-tickets/grants";
import { getBugReport, loadBugTicket } from "./bug-reports";
import { isExploit } from "./categories";
import { alertStaff, DISCORD_COLORS } from "./discord";
import { SupportError, supportConflict, supportNotFound } from "./errors";
import { queueTicketIssue } from "./github-issues";
import type { ClientSession, ObjectIdType } from "./mongo";
import { dropStoredFiles } from "./ticket-attachments";
import { statusLabel } from "./ticket-list";
import { type Actor, openTicket, storeTicketClose } from "./tickets";

/** The parsed create body (the route's zod schema fills the defaults). */
export type BugReportCreate = Required<BugReportCreateInput>;

/** The staff member of a request, for the staff log. */
export const staffOf = (actor: Actor): StaffActor => ({
	id: actor.userId,
	name: actor.name,
	steamId: actor.steamId,
});

/**
 * The issue number staff typed, null for an empty box; 400 for anything that
 * is not a titantf/titan issue.
 */
export function issueOfInput(text: string): number | null {
	if (!text.trim()) {
		return null;
	}
	const issue = parseBugIssue(text);
	if (issue === null) {
		throw new SupportError(
			400,
			"INVALID_ISSUE",
			"Give a titantf/titan issue number, #number or issue link."
		);
	}
	return issue;
}

/** `$set` / `$unset` of a linked issue: set by hand, or none (not filed). */
function issueUpdate(issue: number | null) {
	if (issue === null) {
		return {
			set: { "github.skip": "staff" },
			unset: [
				"github.issue",
				"github.url",
				"github.duplicateOf",
				"github.error",
				"github.claimAt",
			],
		};
	}
	return {
		set: { "github.issue": issue, "github.url": bugIssueUrl(issue) },
		unset: [
			"github.skip",
			"github.duplicateOf",
			"github.error",
			"github.claimAt",
			"github.attempts",
		],
	};
}

const unsetOf = (paths: string[]) =>
	Object.fromEntries(paths.map((p) => [p, 1 as const]));

/** POST /api/support/admin/bug-reports: a bug logged for a player. */
export async function createBugReport(
	actor: Actor,
	input: BugReportCreate
): Promise<{ number: number }> {
	const reporter = await UserModel.findById(input.reporterId, {
		name: 1,
		steamId: 1,
	}).lean<{ _id: ObjectIdType; name?: string; steamId?: string | null }>();
	if (!reporter) {
		throw supportNotFound("No player with this account.");
	}
	const issue = issueOfInput(input.issue);
	const userId = String(reporter._id);
	const ticket = await withTransaction(async (session) => {
		const t = await openTicket({
			actor: {
				name: reporter.name ?? "Player",
				role: "user",
				steamId: reporter.steamId ?? null,
				userId,
			},
			category: input.category,
			message: input.message,
			ref: { id: "bug", type: "bug" },
			session,
			subject: input.subject,
		});
		const triage = {
			...(input.area ? { "bug.area": input.area } : {}),
			...(input.severity ? { "bug.severity": input.severity } : {}),
			...(issue === null ? {} : issueUpdate(issue).set),
		};
		if (Object.keys(triage).length > 0) {
			await BugReportModel.updateOne(
				{ _id: t._id },
				{ $set: triage },
				{ session }
			);
		}
		await SupportReportModel.create(
			[
				{
					kind: "bug",
					steamId: reporter.steamId ?? undefined,
					ticketId: t._id,
					type: input.category,
					userId,
				},
			],
			{ session }
		);
		await logStaffAction(
			staffOf(actor),
			`logged bug report #${t.number} "${input.subject}" for user ${userId}`,
			{ session }
		);
		return t;
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.message,
		ticketNumber: ticket.number,
		title: `New Bug Report #${ticket.number} (logged by ${actor.name})`,
	});
	if (issue === null) {
		queueTicketIssue(ticket.number, ticket.category);
	}
	return { number: ticket.number };
}

/** What an edit sets the status to (player reports too). */
export const STATUS_OF = {
	closed: TICKET_STATUS.closed,
	open: TICKET_STATUS.open,
	waiting: TICKET_STATUS.supportReply,
} as const;

interface Changes {
	said: string[];
	set: Record<string, unknown>;
	unset: string[];
}

/** A plain text field: set when it changed. */
function textChange(
	changes: Changes,
	field: "category" | "message" | "subject",
	next: string | undefined,
	now: string | undefined,
	words: string
) {
	if (next !== undefined && next !== now) {
		changes.set[field] = next;
		changes.said.push(words);
	}
}

/** A triage field (severity, area): set, or unset for null. */
function triageChange(
	changes: Changes,
	field: "area" | "severity",
	next: string | null | undefined,
	now: string | null | undefined,
	label: string | null
) {
	if (next === undefined || next === (now ?? null)) {
		return;
	}
	if (next) {
		changes.set[`bug.${field}`] = next;
	} else {
		changes.unset.push(`bug.${field}`);
	}
	changes.said.push(`${field} ${label ?? "unset"}`);
}

/** The linked issue: a number, or none (not filed). */
function issueChange(
	changes: Changes,
	text: string | undefined,
	now: number | null
) {
	if (text === undefined) {
		return;
	}
	const issue = issueOfInput(text);
	if (issue === now) {
		return;
	}
	const change = issueUpdate(issue);
	Object.assign(changes.set, change.set);
	changes.unset.push(...change.unset);
	changes.said.push(issue ? `GitHub issue #${issue}` : "no GitHub issue");
}

/** The field changes of an edit, as `$set` / `$unset` and log words. */
function fieldChanges(
	t: Awaited<ReturnType<typeof loadBugTicket>>,
	input: BugReportUpdateInput
): Changes {
	const changes: Changes = { said: [], set: {}, unset: [] };
	textChange(
		changes,
		"subject",
		input.subject,
		t.subject,
		`subject "${input.subject}"`
	);
	textChange(changes, "message", input.message, t.message, "description");
	textChange(
		changes,
		"category",
		input.category,
		t.category,
		`category ${input.category}`
	);
	triageChange(
		changes,
		"severity",
		input.severity,
		t.bug?.severity,
		input.severity ? BUG_SEVERITY_LABELS[input.severity] : null
	);
	triageChange(
		changes,
		"area",
		input.area,
		t.bug?.area,
		input.area ? BUG_AREA_LABELS[input.area] : null
	);
	issueChange(changes, input.issue, t.github?.issue ?? null);
	// An exploit filed under another category is still one: its text stays off
	// the public GitHub until staff file it by hand.
	if (
		changes.set.category &&
		isExploit(t) &&
		!(t.github?.issue || changes.set["github.issue"])
	) {
		changes.set["github.skip"] ??= "exploit";
	}
	return changes;
}

/** The new status, and when a closed report was reopened with it. */
const statusFields = (from: unknown, status: number) => ({
	status,
	...(from === TICKET_STATUS.closed ? { reopenedAt: new Date() } : {}),
});

/** Saves the changed fields, in the player's "My reports" too. */
async function storeFields(
	id: ObjectIdType,
	{ set, unset }: Pick<Changes, "set" | "unset">,
	session: ClientSession
): Promise<void> {
	if (Object.keys(set).length > 0 || unset.length > 0) {
		await BugReportModel.updateOne(
			{ _id: id },
			{
				...(Object.keys(set).length > 0 ? { $set: set } : {}),
				...(unset.length > 0 ? { $unset: unsetOf(unset) } : {}),
			},
			{ session }
		);
	}
	if (set.category) {
		// That list shows the category.
		await SupportReportModel.updateOne(
			{ ticketId: id },
			{ $set: { type: set.category } },
			{ session }
		);
	}
}

/** PATCH /api/support/admin/bug-reports/:number */
export async function updateBugReport(
	number: number,
	actor: Actor,
	input: BugReportUpdateInput
): Promise<BugReportDetail> {
	const { afterClose, reopened } = await withTransaction(async (session) => {
		const t = await loadBugTicket(number, session);
		const { said, set, unset } = fieldChanges(t, input);
		// Set when this edit closes an open report (not one already closed).
		let closing = false;
		let wasClosed = false;
		const status = input.status ? STATUS_OF[input.status] : t.status;
		if (status !== t.status) {
			// storeTicketClose below closes it (and tells the player).
			closing = status === TICKET_STATUS.closed;
			if (!closing) {
				wasClosed = t.status === TICKET_STATUS.closed;
				Object.assign(set, statusFields(t.status, status));
			}
			said.push(`status ${statusLabel(status)}`);
		}
		if (said.length === 0) {
			return { afterClose: null, reopened: false };
		}
		await storeFields(t._id, { set, unset }, session);
		await logStaffAction(
			staffOf(actor),
			`edited bug report #${number}: ${said.join(", ")}`,
			{ session }
		);
		// Closing notifies the player and relays it, like the ticket page.
		const after = closing
			? await storeTicketClose(number, actor, {
					asStaff: true,
					seen: input.seen,
					session,
				})
			: null;
		return { afterClose: after, reopened: wasClosed };
	});
	if (reopened) {
		// A reopened report was not handled after all (#1164).
		await adminXpReportsReopened([number], "reopened by staff");
	}
	await afterClose?.();
	return await getBugReport(number);
}

/**
 * DELETE /api/support/admin/bug-reports/:number: the report, its replies,
 * relays, report row and files, and the ticket it was copied from (#1629, the
 * same id). A report whose approval paid reward tickets is refused until the
 * approval is reversed.
 */
export async function deleteBugReport(
	number: number,
	actor: Actor
): Promise<{ ok: true }> {
	const files = await withTransaction(async (session) => {
		const t = await loadBugTicket(number, session);
		const grant = await findGrant("report", String(number), session);
		if (grant?.active) {
			throw supportConflict(
				"REPORT_APPROVED",
				"This report's approval paid reward tickets. Reverse the approval first."
			);
		}
		const byTicket = { ticketId: t._id };
		await BugReportMessageModel.deleteMany(byTicket, { session });
		await SupportReplyModel.deleteMany(byTicket, { session });
		await SupportRelayModel.deleteMany(byTicket, { session });
		await SupportReportModel.deleteMany(byTicket, { session });
		await BugReportModel.deleteOne({ _id: t._id }, { session });
		await SupportTicketModel.deleteOne({ _id: t._id }, { session });
		await logStaffAction(
			staffOf(actor),
			`deleted bug report #${number} "${t.subject}" (${t.category}) by user ${String(t.userId)}`,
			{ session }
		);
		return t.attachments ?? [];
	});
	await dropStoredFiles(files);
	return { ok: true };
}
