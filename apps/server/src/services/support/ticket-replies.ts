// What every reply to a support ticket or report writes, whoever posts it: the
// author or staff (./tickets.ts replyToTicket, "Post & Close" included) and the
// closing note the retention sweep posts on a ticket with no reply for 12
// months (services/retention/idle-ticket-rule.ts).
import type { TicketStatus } from "@hype/db";

import type { CaseStore } from "./cases";
import type { ClientSession, ObjectIdType } from "./mongo";
import type { SupportNotification } from "./notify";

export const ticketHref = (n: number) => `/tickets/${n}`;
export const adminTicketHref = (n: number) => `/admin/support/tickets/${n}`;

/** The notification the ticket's author gets when staff close it. */
export const ticketClosedNotification = (
	number: number,
	name = "Ticket"
): SupportNotification => ({
	href: ticketHref(number),
	message: `${name} #${number} has been closed. If your issue has not been resolved, you can reopen it by adding a reply.`,
	ref: number,
	title: `${name} Closed`,
	type: "support.ticket.closed",
});

/** The notification the ticket's author gets for a staff reply. */
export const supportReplyNotification = (
	number: number,
	name = "Ticket"
): SupportNotification => ({
	href: ticketHref(number),
	message: `${name} #${number} has a new support reply.`,
	ref: number,
	title: "Support Reply",
	type: "support.ticket.reply",
});

/**
 * Whether what `actorId` does on a ticket is told to its author: not when they
 * wrote it themselves, and not when it has none. An imported ticket whose
 * author the import could not resolve is stored without one, past the schema's
 * `required`, and a notification needs a recipient.
 */
export const tellsAuthor = (
	ticket: { userId?: ObjectIdType | string | null },
	actorId: string
): boolean => Boolean(ticket.userId) && String(ticket.userId) !== actorId;

export interface TicketReplyInput {
	author: { steamId?: string | null; userId: ObjectIdType | string };
	message: string;
	/** Posted by staff, or by the site itself. */
	staff: boolean;
	/** The ticket's status after the reply. */
	status: TicketStatus;
	/** Where the record and its messages are kept (./cases.ts). */
	store: CaseStore;
	ticketId: ObjectIdType;
}

/**
 * Insert the reply and date the ticket by it, inside the caller's
 * transaction: `lastReplyAt` becomes now (and `updatedAt`, through the
 * schema's timestamps), `replyCount` goes up and the status is set. So a
 * close posted this way is dated the same way whoever posts it, and the
 * closed-ticket retention rule counts its 2 years from it.
 */
export async function writeTicketReply(
	input: TicketReplyInput,
	session: ClientSession
): Promise<{ _id: ObjectIdType }> {
	const [reply] = await input.store.messages.create(
		[
			{
				message: input.message,
				staff: input.staff,
				steamId: input.author.steamId ?? undefined,
				ticketId: input.ticketId,
				userId: input.author.userId,
			},
		],
		{ session }
	);
	if (!reply) {
		throw new Error("reply insert failed");
	}
	await input.store.records.updateOne(
		{ _id: input.ticketId },
		{
			$inc: { replyCount: 1 },
			$set: { lastReplyAt: new Date(), status: input.status },
		},
		{ session }
	);
	return reply;
}
