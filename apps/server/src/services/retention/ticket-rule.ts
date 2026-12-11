// Closed support tickets, 2 years after they were closed, with their replies
// and their report index rows (reports are tickets). How a close is dated:
// ./ticket-parts.
//
// Never deleted by this rule, whatever their age: tickets of held players,
// tickets that name a held player (by SteamID or, for a player report, by
// nickname), and tickets another record points at: a sponsored-server order
// (a payment) or a sponsorship request. Staff application tickets follow
// their application (./application-rule).
import type { mongoose } from "@hype/db";
import { SupportTicketModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notHeldPlayer } from "./hold-filters";
import { CLOSED_TICKET_RETENTION_DAYS } from "./periods";
import type {
	Filter,
	RemoveResult,
	RetentionRule,
	Row,
	RuleContext,
} from "./rule";
import type { TicketRow } from "./ticket-parts";
import {
	closedBefore,
	countTicketDependents,
	deleteTicketsWithDependents,
	notReferencedTicket,
	TICKET_TEXT_PROJECTION,
	ticketsNamingHeld,
} from "./ticket-parts";

type Id = mongoose.Types.ObjectId;

const keepNamingHeld = (rows: Row[], ctx: RuleContext) =>
	ticketsNamingHeld(rows as unknown as TicketRow[], ctx);

/**
 * One transaction: re-read which of `ids` still match (a reply reopens a
 * ticket), then delete their replies, report rows and the tickets.
 */
function removeTickets(ids: Id[], filter: Filter): Promise<RemoveResult> {
	return withTransaction(async (session): Promise<RemoveResult> => {
		const still = await SupportTicketModel.collection
			.find({ $and: [{ _id: { $in: ids } }, filter] }, { session })
			.project<{ _id: Id }>({ _id: 1 })
			.toArray();
		if (still.length === 0) {
			return { deleted: 0, dependents: {} };
		}
		const { support_tickets: deleted = 0, ...dependents } =
			await deleteTicketsWithDependents(
				still.map((t) => t._id),
				session
			);
		return { deleted, dependents };
	});
}

export const closedTicketRule: RetentionRule = {
	ageField: "_id",
	countDependents: countTicketDependents,
	dependents: ["support_replies", "support_reports"],
	days: CLOSED_TICKET_RETENTION_DAYS,
	expired: closedBefore,
	keep: keepNamingHeld,
	model: SupportTicketModel,
	notHeld: async ({ holds }) => ({
		...notHeldPlayer(holds, { steamId: "steamId", users: ["userId"] }),
		...(await notReferencedTicket()),
	}),
	projection: TICKET_TEXT_PROJECTION,
	remove: removeTickets,
};
