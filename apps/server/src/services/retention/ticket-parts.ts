// What the ticket rules share: closed support tickets (./ticket-rule), idle
// open tickets to close (./idle-ticket-rule) and decided staff applications,
// whose tickets go with them (./application-rule).
//
// Tickets have no close date. A closed ticket was closed at or before its
// last write (`updatedAt`, set by the close itself) and, for a ticket
// imported from the old site (no `updatedAt`), before its import, which is
// when its `_id` was made. A ticket counts as closed before a cutoff only when
// all three, and its last reply, are older than the cutoff.
import {
	mongoose,
	SponsorshipRequestModel,
	StaffApplicationModel,
	StartupOrderModel,
	SupportReplyModel,
	SupportReportModel,
	SupportTicketModel,
	TICKET_STATUS,
} from "@hype/db";

import type { Filter, RuleContext } from "./rule";
import { steamIdsIn } from "./steam-mentions";

type Id = mongoose.Types.ObjectId;

const replies = SupportReplyModel.collection;
const reports = SupportReportModel.collection;

/** The `_id` made at `date`: rows with a smaller `_id` were made before it. */
export const idBefore = (date: Date): Id =>
	mongoose.Types.ObjectId.createFromTime(Math.floor(date.getTime() / 1000));

/** Tickets closed, and last written and replied to, before `cutoff`. */
export const closedBefore = (cutoff: Date): Filter => ({
	_id: { $lt: idBefore(cutoff) },
	lastReplyAt: { $not: { $gte: cutoff } },
	status: TICKET_STATUS.closed,
	updatedAt: { $not: { $gte: cutoff } },
});

export interface TicketRow {
	_id: Id;
	message?: string;
	ref?: { id?: string; type?: string };
	subject?: string;
}

/** The ticket fields `ticketsNamingHeld` reads. */
export const TICKET_TEXT_PROJECTION = {
	message: 1,
	ref: 1,
	subject: 1,
} as const;

/** True when the ticket or one of its replies names a held player. */
function namesHeldPlayer(
	ticket: TicketRow,
	replyTexts: readonly string[],
	ctx: RuleContext
): boolean {
	const refId = ticket.ref?.id?.trim().toLowerCase() ?? "";
	if (ticket.ref?.type === "player" && ctx.holds.names.has(refId)) {
		return true;
	}
	const texts = [ticket.subject, ticket.message, ticket.ref?.id, ...replyTexts];
	return texts.some((text) =>
		steamIdsIn(text ?? "").some((id) => ctx.holds.steamIds.has(id))
	);
}

/**
 * Ids of the tickets that name a held player (by SteamID in the ticket or a
 * reply, or by nickname in a player report).
 */
export async function ticketsNamingHeld(
	tickets: readonly TicketRow[],
	ctx: RuleContext
): Promise<Set<string>> {
	const byTicket = new Map<string, string[]>();
	const found = await replies
		.find(
			{ ticketId: { $in: tickets.map((t) => t._id) } },
			{ projection: { message: 1, ticketId: 1 } }
		)
		.toArray();
	for (const reply of found) {
		const key = String(reply.ticketId);
		byTicket.set(key, [...(byTicket.get(key) ?? []), String(reply.message)]);
	}
	const naming = new Set<string>();
	for (const ticket of tickets) {
		if (namesHeldPlayer(ticket, byTicket.get(String(ticket._id)) ?? [], ctx)) {
			naming.add(String(ticket._id));
		}
	}
	return naming;
}

/** Narrows a reference check to some tickets, inside a transaction. */
export interface TicketScope {
	ids: readonly Id[];
	session: mongoose.mongo.ClientSession;
}

/** Tickets the rows of `models` point at (`ticketId`), of `scope` if given. */
export async function ticketsPointedAtBy(
	models: readonly { collection: mongoose.Collection }[],
	scope?: TicketScope
): Promise<unknown[]> {
	const ticketId = scope
		? { $in: [...scope.ids], $type: "objectId" }
		: { $type: "objectId" };
	const pointedAt: unknown[] = [];
	for (const model of models) {
		// One read at a time: reads of one transaction may not run in parallel.
		// biome-ignore lint/performance/noAwaitInLoops: see above
		const ids = await model.collection.distinct(
			"ticketId",
			{ ticketId },
			scope ? { session: scope.session } : {}
		);
		pointedAt.push(...ids);
	}
	return pointedAt;
}

/** Tickets of these kinds belong to a record that has its own period (or none). */
const KEPT_REF_TYPES = ["application", "sponsorship", "startup_order"];

/**
 * Tickets no other record points at: no sponsored-server order (a payment),
 * staff application or sponsorship request, and no ticket of those kinds.
 * The check every ticket rule shares (deleting closed tickets, closing idle
 * ones); with `scope`, read again inside the caller's transaction.
 */
export async function notReferencedTicket(
	scope?: TicketScope
): Promise<Filter> {
	const pointedAt = await ticketsPointedAtBy(
		[StartupOrderModel, StaffApplicationModel, SponsorshipRequestModel],
		scope
	);
	return {
		$nor: [
			{ _id: { $in: pointedAt } },
			{ "ref.type": { $in: KEPT_REF_TYPES } },
		],
	};
}

/** Replies and report rows of `ticketIds`, by collection. */
export async function countTicketDependents(
	ticketIds: readonly Id[]
): Promise<Record<string, number>> {
	const ids = [...ticketIds];
	const [supportReplies, supportReports] = await Promise.all([
		replies.countDocuments({ ticketId: { $in: ids } }),
		reports.countDocuments({ ticketId: { $in: ids } }),
	]);
	return { support_replies: supportReplies, support_reports: supportReports };
}

/**
 * Delete `ticketIds` with their replies and report rows, inside the caller's
 * transaction. Counts by collection.
 */
export async function deleteTicketsWithDependents(
	ticketIds: readonly Id[],
	session: mongoose.mongo.ClientSession
): Promise<Record<string, number>> {
	const ids = [...ticketIds];
	const supportReplies = await replies.deleteMany(
		{ ticketId: { $in: ids } },
		{ session }
	);
	const supportReports = await reports.deleteMany(
		{ ticketId: { $in: ids } },
		{ session }
	);
	const tickets = await SupportTicketModel.collection.deleteMany(
		{ _id: { $in: ids } },
		{ session }
	);
	return {
		support_replies: supportReplies.deletedCount,
		support_reports: supportReports.deletedCount,
		support_tickets: tickets.deletedCount,
	};
}
