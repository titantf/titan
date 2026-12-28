// What the ticket rules share: closed support tickets (./ticket-rule), idle
// open tickets to close (./idle-ticket-rule) and decided staff applications,
// whose conversations go with them (./application-rule). The records that left
// the tickets follow the ticket rules in their own collections (#1629), so the
// parts take the store they work on (support/cases.ts).
//
// Tickets have no close date. A closed ticket was closed at or before its
// last write (`updatedAt`, set by the close itself) and, for a ticket
// imported from the old site (no `updatedAt`), before its import, which is
// when its `_id` was made. A ticket counts as closed before a cutoff only when
// all three, and its last reply, are older than the cutoff.
import {
	MapRequestModel,
	mongoose,
	SponsorshipRequestModel,
	StaffApplicationModel,
	StartupOrderModel,
	SupportReportModel,
	SupportTopicModel,
	TICKET_STATUS,
} from "@hype/db";

import { CASE_STORES, type CaseStore } from "../support/cases";
import type { Filter, RuleContext } from "./rule";
import { steamIdsIn } from "./steam-mentions";

type Id = mongoose.Types.ObjectId;

const reports = SupportReportModel.collection;
/** The public copies of tickets: they go with their ticket (#4112). */
const topics = SupportTopicModel.collection;

/** The `_id` made at `date`: rows with a smaller `_id` were made before it. */
export const idBefore = (date: Date): Id =>
	mongoose.Types.ObjectId.createFromTime(Math.floor(date.getTime() / 1000));

/** Tickets made, last written and last replied to before `cutoff`. */
export const quietBefore = (cutoff: Date): Filter => ({
	_id: { $lt: idBefore(cutoff) },
	lastReplyAt: { $not: { $gte: cutoff } },
	updatedAt: { $not: { $gte: cutoff } },
});

/** Tickets closed, and last written and replied to, before `cutoff`. */
export const closedBefore = (cutoff: Date): Filter => ({
	...quietBefore(cutoff),
	status: TICKET_STATUS.closed,
});

export interface TicketRow {
	_id: Id;
	message?: string;
	ref?: { id?: string; steamId?: string; type?: string };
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
	const texts = [
		ticket.subject,
		ticket.message,
		ticket.ref?.id,
		ticket.ref?.steamId,
		...replyTexts,
	];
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
	ctx: RuleContext,
	store: CaseStore = CASE_STORES.ticket
): Promise<Set<string>> {
	const byTicket = new Map<string, string[]>();
	const found = await store.messages.collection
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
 * staff application, sponsorship or map request, and no ticket of those kinds.
 * A record has the same id and `ref` in every collection, so this holds for
 * the conversations that left the tickets too (#1629): they stay as
 * long as the row that points at them, and longer when staff deleted that.
 * The check every ticket rule shares (deleting closed tickets, closing idle
 * ones); with `scope`, read again inside the caller's transaction.
 */
export async function notReferencedTicket(
	scope?: TicketScope
): Promise<Filter> {
	const pointedAt = await ticketsPointedAtBy(
		[
			StartupOrderModel,
			StaffApplicationModel,
			SponsorshipRequestModel,
			MapRequestModel,
		],
		scope
	);
	return {
		$nor: [
			{ _id: { $in: pointedAt } },
			{ "ref.type": { $in: KEPT_REF_TYPES } },
		],
	};
}

/** Messages, report rows and topics of the records `ticketIds`, by collection. */
export async function countTicketDependents(
	ticketIds: readonly Id[],
	{ messages }: CaseStore = CASE_STORES.ticket
): Promise<Record<string, number>> {
	const ids = [...ticketIds];
	const [replies, supportReports, publicTopics] = await Promise.all([
		messages.collection.countDocuments({ ticketId: { $in: ids } }),
		reports.countDocuments({ ticketId: { $in: ids } }),
		topics.countDocuments({ ticketId: { $in: ids } }),
	]);
	return {
		[messages.collection.collectionName]: replies,
		support_reports: supportReports,
		support_topics: publicTopics,
	};
}

/**
 * Delete the records `ticketIds` with their messages, report rows and public
 * topics, inside the caller's transaction. Counts by collection.
 */
export async function deleteTicketsWithDependents(
	ticketIds: readonly Id[],
	session: mongoose.mongo.ClientSession,
	{ messages, records }: CaseStore = CASE_STORES.ticket
): Promise<Record<string, number>> {
	const ids = [...ticketIds];
	const replies = await messages.collection.deleteMany(
		{ ticketId: { $in: ids } },
		{ session }
	);
	const supportReports = await reports.deleteMany(
		{ ticketId: { $in: ids } },
		{ session }
	);
	const publicTopics = await topics.deleteMany(
		{ ticketId: { $in: ids } },
		{ session }
	);
	const tickets = await records.collection.deleteMany(
		{ _id: { $in: ids } },
		{ session }
	);
	return {
		[messages.collection.collectionName]: replies.deletedCount,
		[records.collection.collectionName]: tickets.deletedCount,
		support_reports: supportReports.deletedCount,
		support_topics: publicTopics.deletedCount,
	};
}
