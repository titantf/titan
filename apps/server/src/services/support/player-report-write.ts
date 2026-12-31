// Player and content reports on the staff console (#1629), write side: staff
// log a report for a player, edit one (subject, text, category, status) and
// delete one. Every change is written to the staff log. Read side and
// filters: ./player-reports.ts. Replies, notes, assigning and closing are the
// shared conversation (./tickets.ts, ./cases.ts).
//
//   POST   /api/support/admin/reports           mod    log a report for a player
//   PATCH  /api/support/admin/reports/:number   mod    edit
//   DELETE /api/support/admin/reports/:number   admin  delete (replies too)
import type {
	ReportCreateInput,
	ReportDetail,
	ReportUpdateInput,
} from "@hype/contracts/admin-reports";
import {
	PlayerReportMessageModel,
	PlayerReportModel,
	SupportRelayModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
	UserModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction } from "../admin/logs";
import { adminXpReportsReopened } from "../admin-xp/hooks-site";
import { findGrant } from "../reward-tickets/grants";
import { STATUS_OF, staffOf } from "./bug-report-write";
import { alertStaff, DISCORD_COLORS } from "./discord";
import { supportConflict, supportNotFound } from "./errors";
import type { ObjectIdType } from "./mongo";
import { getReport, loadReport, type ReportDoc } from "./player-reports";
import { dropStoredFiles } from "./ticket-attachments";
import { statusLabel } from "./ticket-list";
import { type Actor, openTicket, storeTicketClose } from "./tickets";

/** The parsed create body (the route's zod schema fills the defaults). */
export type ReportCreate = Required<ReportCreateInput>;

/** POST /api/support/admin/reports: a report logged for a player. */
export async function createReport(
	actor: Actor,
	input: ReportCreate
): Promise<{ number: number }> {
	const reporter = await UserModel.findById(input.reporterId, {
		name: 1,
		steamId: 1,
	}).lean<{ _id: ObjectIdType; name?: string; steamId?: string | null }>();
	if (!reporter) {
		throw supportNotFound("No player with this account.");
	}
	const userId = String(reporter._id);
	const report = await withTransaction(async (session) => {
		const t = await openTicket({
			actor: {
				name: reporter.name ?? "Player",
				role: "user",
				steamId: reporter.steamId ?? null,
				userId,
			},
			category: input.category,
			message: input.message,
			// Lower case, as the report form writes it: holds and the ban appeal
			// page look a reported player up by it.
			...(input.player
				? { ref: { id: input.player.toLowerCase(), type: "player" as const } }
				: {}),
			session,
			subject: input.subject,
		});
		await SupportReportModel.create(
			[
				{
					kind: "player",
					steamId: reporter.steamId ?? undefined,
					ticketId: t._id,
					type: input.subject,
					userId,
				},
			],
			{ session }
		);
		await logStaffAction(
			staffOf(actor),
			`logged report #${t.number} "${input.subject}" for user ${userId}`,
			{ session }
		);
		return t;
	});
	alertStaff({
		color: DISCORD_COLORS.created,
		description: input.message,
		ticketNumber: report.number,
		title: `New Report #${report.number} (logged by ${actor.name})`,
	});
	return { number: report.number };
}

/** The text fields an edit changes, as `$set` and log words. */
function fieldChanges(t: ReportDoc, input: ReportUpdateInput) {
	const said: string[] = [];
	const set: { category?: string; message?: string; subject?: string } = {};
	if (input.subject !== undefined && input.subject !== t.subject) {
		set.subject = input.subject;
		said.push(`subject "${input.subject}"`);
	}
	if (input.message !== undefined && input.message !== t.message) {
		set.message = input.message;
		said.push("text");
	}
	if (input.category !== undefined && input.category !== t.category) {
		set.category = input.category;
		said.push(`category ${input.category}`);
	}
	return { said, set };
}

/** PATCH /api/support/admin/reports/:number */
export async function updateReport(
	number: number,
	actor: Actor,
	input: ReportUpdateInput
): Promise<ReportDetail> {
	const { afterClose, reopened } = await withTransaction(async (session) => {
		const t = await loadReport(number, session);
		const { said, set } = fieldChanges(t, input);
		const status = input.status ? STATUS_OF[input.status] : t.status;
		const change = status !== t.status;
		// storeTicketClose below closes it (and tells the player).
		const closes = change && status === TICKET_STATUS.closed;
		const reopens = change && t.status === TICKET_STATUS.closed;
		if (change) {
			said.push(`status ${statusLabel(status)}`);
		}
		if (said.length === 0) {
			return { afterClose: null, reopened: false };
		}
		await PlayerReportModel.updateOne(
			{ _id: t._id },
			{
				$set: {
					...set,
					...(change && !closes ? { status } : {}),
					...(reopens ? { reopenedAt: new Date() } : {}),
				},
			},
			{ session }
		);
		if (set.subject) {
			// The player's "My reports" shows the subject.
			await SupportReportModel.updateOne(
				{ ticketId: t._id },
				{ $set: { type: set.subject } },
				{ session }
			);
		}
		await logStaffAction(
			staffOf(actor),
			`edited report #${number}: ${said.join(", ")}`,
			{ session }
		);
		// Closing notifies the player and relays it, like a reply that closes.
		const after = closes
			? await storeTicketClose(number, actor, {
					asStaff: true,
					seen: input.seen,
					session,
				})
			: null;
		return { afterClose: after, reopened: reopens };
	});
	if (reopened) {
		// A reopened report was not handled after all (#1164).
		await adminXpReportsReopened([number], "reopened by staff");
	}
	await afterClose?.();
	return await getReport(number, actor);
}

/**
 * DELETE /api/support/admin/reports/:number: the report, its replies, relays,
 * report row and files, and the ticket it was copied from (#1629, the same
 * id). A report whose approval paid reward tickets is refused until the
 * approval is reversed.
 */
export async function deleteReport(
	number: number,
	actor: Actor
): Promise<{ ok: true }> {
	const files = await withTransaction(async (session) => {
		const t = await loadReport(number, session);
		const grant = await findGrant("report", String(number), session);
		if (grant?.active) {
			throw supportConflict(
				"REPORT_APPROVED",
				"This report's approval paid reward tickets. Reverse the approval first."
			);
		}
		const byReport = { ticketId: t._id };
		await PlayerReportMessageModel.deleteMany(byReport, { session });
		await SupportReplyModel.deleteMany(byReport, { session });
		await SupportRelayModel.deleteMany(byReport, { session });
		await SupportReportModel.deleteMany(byReport, { session });
		await PlayerReportModel.deleteOne({ _id: t._id }, { session });
		await SupportTicketModel.deleteOne({ _id: t._id }, { session });
		await logStaffAction(
			staffOf(actor),
			`deleted report #${number} "${t.subject}" (${t.category}) by user ${String(t.userId)}`,
			{ session }
		);
		return t.attachments ?? [];
	});
	await dropStoredFiles(files);
	return { ok: true };
}
