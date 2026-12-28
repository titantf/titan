// Closed support tickets, bug reports and player reports, 2 years after they
// were closed, with their replies, their report index rows and the public topic
// made from them. How a close is dated: ./ticket-parts.
//
// Never deleted by this rule, whatever their age: tickets of held players,
// tickets that name a held player (by SteamID or, for a player report, by
// nickname), and tickets another record points at: a sponsored-server order
// (a payment) or a sponsorship request. Staff application tickets follow
// their application (./application-rule).
import type { mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import {
	CASE_STORES,
	type CaseStore,
	copiedTicketIds,
	MOVED_STORES,
} from "../support/cases";
import { notHeldPlayer } from "./hold-filters";
import { CLOSED_TICKET_RETENTION_DAYS } from "./periods";
import type { Filter, RemoveResult, RetentionRule } from "./rule";
import {
	closedBefore,
	countTicketDependents,
	deleteTicketsWithDependents,
	notReferencedTicket,
	TICKET_TEXT_PROJECTION,
	type TicketRow,
	ticketsNamingHeld,
} from "./ticket-parts";

type Id = mongoose.Types.ObjectId;

/**
 * One transaction: re-read which of `ids` still match (a reply reopens a
 * record), then delete their messages, report rows and the records.
 */
function removeCases(
	store: CaseStore,
	ids: Id[],
	filter: Filter
): Promise<RemoveResult> {
	const { collection } = store.records;
	return withTransaction(async (session): Promise<RemoveResult> => {
		const still = await collection
			.find({ $and: [{ _id: { $in: ids } }, filter] }, { session })
			.project<{ _id: Id }>({ _id: 1 })
			.toArray();
		if (still.length === 0) {
			return { deleted: 0, dependents: {} };
		}
		const { [collection.collectionName]: deleted = 0, ...dependents } =
			await deleteTicketsWithDependents(
				still.map((t) => t._id),
				session,
				store
			);
		return { deleted, dependents };
	});
}

/** The rule for one kind of record. */
const closedCaseRule = (store: CaseStore): RetentionRule => ({
	ageField: "_id",
	countDependents: (ids) => countTicketDependents(ids, store),
	dependents: [
		store.messages.collection.collectionName,
		"support_reports",
		"support_topics",
	],
	days: CLOSED_TICKET_RETENTION_DAYS,
	expired: closedBefore,
	keep: (rows, ctx) =>
		ticketsNamingHeld(rows as unknown as TicketRow[], ctx, store),
	model: store.records,
	notHeld: async ({ holds }) => ({
		...notHeldPlayer(holds, { steamId: "steamId", users: ["userId"] }),
		...(await notReferencedTicket()),
	}),
	projection: TICKET_TEXT_PROJECTION,
	remove: (ids, filter) => removeCases(store, ids, filter),
});

/**
 * Support tickets. An old ticket copied to a record of its own stays as long
 * as that record does: they share their report rows, and the record may have
 * been answered since.
 */
export const closedTicketRule: RetentionRule = {
	...closedCaseRule(CASE_STORES.ticket),
	notHeld: async ({ holds }) => ({
		...notHeldPlayer(holds, { steamId: "steamId", users: ["userId"] }),
		...(await notReferencedTicket()),
		_id: { $nin: await copiedTicketIds() },
	}),
};

/** Every kind that left the tickets; run before the tickets (./rules.ts). */
export const closedReportRules: readonly RetentionRule[] =
	MOVED_STORES.map(closedCaseRule);
