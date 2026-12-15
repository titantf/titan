// Staff review of a report ticket (player and cheater reports, bug reports,
// content reports): "Approve report" credits the reporter reward tickets
// once per ticket (services/reward-tickets/grants.ts, keyed on the ticket
// number); "Reverse approval" takes them back. Closing or replying to the
// ticket grants nothing.
import type {
	ReportReview,
	ReportReviewResult,
} from "@hype/contracts/reward-tickets";
import { CONTENT_REPORT_TYPES } from "@hype/contracts/support";
import { type mongoose, SupportTicketModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { logStaffAction } from "../../admin/logs";

import {
	findGrant,
	grantForApproval,
	reverseApproval,
} from "../../reward-tickets/grants";
import { getTicketSettings } from "../../reward-tickets/settings";
import { supportConflict, supportForbidden, supportNotFound } from "../errors";
import type { Actor } from "../tickets";

type ClientSession = mongoose.ClientSession;

/** Ticket ref types that are reports. */
export const REPORT_REF_TYPES: readonly string[] = [
	"player",
	"bug",
	...CONTENT_REPORT_TYPES,
];

interface TicketRow {
	category?: string;
	number: number;
	ref?: { type?: string | null } | null;
	userId: mongoose.Types.ObjectId;
}

/**
 * Report categories for tickets without a ref, including the legacy bug
 * categories ("Server Bug", "Website Bug", "Item/Loot Bug", ...).
 */
const REPORT_CATEGORY = /^(Player|Bug) Report$|^Report | Bug$/;

const isReport = (t: TicketRow) =>
	REPORT_REF_TYPES.includes(t.ref?.type ?? "") ||
	REPORT_CATEGORY.test(t.category ?? "");

async function ticketOf(
	number: number,
	session?: ClientSession
): Promise<TicketRow> {
	const ticket = await SupportTicketModel.findOne(
		{ number },
		{ category: 1, number: 1, ref: 1, userId: 1 }
	)
		.session(session ?? null)
		.lean<TicketRow>();
	if (!ticket) {
		throw supportNotFound("This ticket does not exist.");
	}
	return ticket;
}

async function reviewOf(
	ticket: TicketRow,
	actor: Actor,
	session?: ClientSession
): Promise<ReportReview> {
	const [grant, settings] = await Promise.all([
		findGrant("report", String(ticket.number), session),
		getTicketSettings(session),
	]);
	const approved = Boolean(grant?.active);
	return {
		amount: approved ? (grant?.amount ?? 0) : 0,
		approved,
		approvedAt: approved ? (grant?.approvedAt?.toISOString() ?? null) : null,
		eligible: isReport(ticket),
		perReport: settings.perReport,
		reporterId: String(ticket.userId),
		reversedAt: grant?.reversedAt?.toISOString() ?? null,
		self: String(ticket.userId) === actor.userId,
	};
}

/** GET /api/support/admin/tickets/:number/report-review */
export async function getReportReview(
	number: number,
	actor: Actor
): Promise<ReportReview> {
	return await reviewOf(await ticketOf(number), actor);
}

/** POST /api/support/admin/tickets/:number/report/approve */
export async function approveReport(
	number: number,
	actor: Actor
): Promise<ReportReviewResult> {
	return await withTransaction(async (session) => {
		const ticket = await ticketOf(number, session);
		if (!isReport(ticket)) {
			throw supportConflict("NOT_A_REPORT", "This ticket is not a report.");
		}
		if (String(ticket.userId) === actor.userId) {
			throw supportForbidden("You cannot approve your own report.");
		}
		const { perReport } = await getTicketSettings(session);
		const tickets = await grantForApproval(
			{
				actorId: actor.userId,
				amount: perReport,
				source: "report",
				sourceId: String(number),
				userId: ticket.userId,
			},
			session
		);
		if (tickets === null) {
			throw supportConflict(
				"ALREADY_APPROVED",
				"This report is already approved."
			);
		}
		await logStaffAction(
			{ id: actor.userId, name: actor.name, steamId: actor.steamId },
			`approved report ticket #${number} (+${tickets} reward tickets to user ${String(ticket.userId)})`,
			{ session }
		);
		return { ...(await reviewOf(ticket, actor, session)), tickets };
	});
}

/** POST /api/support/admin/tickets/:number/report/reverse { reason } */
export async function reverseReport(
	number: number,
	actor: Actor,
	reason: string
): Promise<ReportReviewResult> {
	return await withTransaction(async (session) => {
		const ticket = await ticketOf(number, session);
		const note = reason.trim();
		const tickets = await reverseApproval(
			{
				actorId: actor.userId,
				note,
				source: "report",
				sourceId: String(number),
			},
			session
		);
		if (tickets === null) {
			throw supportConflict(
				"NOT_APPROVED",
				"This report has no approval to reverse."
			);
		}
		await logStaffAction(
			{ id: actor.userId, name: actor.name, steamId: actor.steamId },
			`reversed the approval of report ticket #${number} (-${tickets} reward tickets from user ${String(ticket.userId)}): ${note}`,
			{ session }
		);
		return { ...(await reviewOf(ticket, actor, session)), tickets };
	});
}
