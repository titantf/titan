// Open support tickets, bug reports and player reports with no reply from
// anyone (the author, staff or anyone else) for 12 months are closed, not deleted (CEO decision, 7 Dec 2026). The
// sweep posts a closing note to the author on the ticket, as the site's
// support sender (support/people.ts SITE_AUTHOR_ID, a staff reply), through
// the same writes as a staff "Post & Close" (support/ticket-replies.ts): the
// close is dated like a staff close, and the closed-ticket rule
// (./ticket-rule) counts its 2 years from it.
//
// Idle: not closed, made before the cutoff, and no reply since: neither its
// `lastReplyAt` nor any of its reply rows is newer (an imported ticket may
// have reply rows but no `lastReplyAt`). Staff who reopen a ticket start the 12
// months again (`reopenedAt`). Never closed by this rule, whatever
// its age: a ticket a payment, a staff application or a sponsorship request
// points at (./ticket-parts notReferencedTicket, the check the delete rule
// uses). Holds do not apply: closing deletes nothing, and the delete rule
// still respects them.
//
// The close re-checks all of that inside its transaction and writes the
// ticket, so a reply that lands after the sweep read the ticket either is
// seen there or conflicts with the close, whose retry then sees it. The
// author is notified like for any staff reply, after the commit
// (support/notify.ts); no Discord alert and no email per close. Nothing
// there can undo or fail the close: a ticket without an author gets no
// notification, and a notification that fails is logged and skipped.
import { type mongoose, TICKET_STATUS } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import {
	CASE_STORES,
	type CaseStore,
	copiedTicketIds,
	MOVED_STORES,
} from "../support/cases";
import { notifyUser } from "../support/notify";
import { SITE_AUTHOR_ID } from "../support/people";
import {
	supportReplyNotification,
	writeTicketReply,
} from "../support/ticket-replies";
import { IDLE_TICKET_CLOSE_DAYS } from "./periods";
import type { Filter, RemoveResult, RetentionRule, RuleContext } from "./rule";
import { notReferencedTicket } from "./ticket-parts";

type Id = mongoose.Types.ObjectId;

/** The note posted on the ticket as it closes (CEO wording, 7 Dec 2026). */
export const IDLE_TICKET_CLOSING_NOTE =
	"Closed after 12 months without activity. Open a new ticket if you still need help.";

/** Open tickets made before `cutoff`; a last reply or reopening is older too. */
const idleSince = (cutoff: Date): Filter => ({
	createdAt: { $lt: cutoff },
	lastReplyAt: { $not: { $gte: cutoff } },
	reopenedAt: { $not: { $gte: cutoff } },
	status: { $ne: TICKET_STATUS.closed },
});

/** Which of `ticketIds` have a reply row made at or after `cutoff`. */
async function repliedSince(
	store: CaseStore,
	ticketIds: readonly Id[],
	cutoff: Date,
	session?: mongoose.mongo.ClientSession
): Promise<Set<string>> {
	const ids = await store.messages.collection.distinct(
		"ticketId",
		{ createdAt: { $gte: cutoff }, ticketId: { $in: [...ticketIds] } },
		session ? { session } : {}
	);
	return new Set(ids.map(String));
}

interface IdleTicket {
	_id: Id;
	number: number;
	/**
	 * Null or absent on an imported ticket whose author the import could not
	 * resolve (it writes the reference raw, past the schema's `required`).
	 */
	userId?: Id | null;
}

/**
 * Tell the author of each ticket the run just closed. This runs after the
 * commit, so the closes stand whatever happens here and nothing may throw: a
 * throw would fail the rule and with it the job, leave the rest of the batch
 * untold and the later batches open. A ticket without an author is skipped; a
 * notification that fails is logged, and the next author is still told.
 */
async function notifyAuthors(
	store: CaseStore,
	closed: readonly IdleTicket[]
): Promise<void> {
	for (const ticket of closed) {
		if (!ticket.userId) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one notification at a time keeps the load low
			await notifyUser(
				ticket.userId,
				supportReplyNotification(ticket.number, store.name)
			);
		} catch (error) {
			logEvent(
				"warn",
				{
					action: "retention.idle_ticket_notify_failed",
					ticket: ticket.number,
				},
				error
			);
		}
	}
}

/**
 * One transaction: re-read which of `ids` are still idle, open and not
 * pointed at, then post the closing note on each and close it. The authors
 * are notified once it has committed (`notifyAuthors`, which never throws).
 */
async function closeIdleCases(
	store: CaseStore,
	ids: Id[],
	filter: Filter,
	ctx: RuleContext
): Promise<RemoveResult> {
	const closed = await withTransaction(async (session) => {
		const still = (await store.records.collection
			.find(
				{
					$and: [
						{ _id: { $in: ids } },
						filter,
						await notReferencedTicket({ ids, session }),
					],
				},
				{ projection: { number: 1, userId: 1 }, session }
			)
			.toArray()) as IdleTicket[];
		const replied = await repliedSince(
			store,
			still.map((ticket) => ticket._id),
			ctx.cutoff,
			session
		);
		const idle = still.filter((ticket) => !replied.has(String(ticket._id)));
		for (const ticket of idle) {
			// biome-ignore lint/performance/noAwaitInLoops: writes of one transaction run one at a time
			await writeTicketReply(
				{
					author: { userId: SITE_AUTHOR_ID },
					message: IDLE_TICKET_CLOSING_NOTE,
					staff: true,
					status: TICKET_STATUS.closed,
					store,
					ticketId: ticket._id,
				},
				session
			);
		}
		return idle;
	});
	await notifyAuthors(store, closed);
	return { deleted: closed.length };
}

/** The rule for one kind of record. */
const idleCaseRule = (store: CaseStore): RetentionRule => ({
	action: "close",
	ageField: "_id",
	days: IDLE_TICKET_CLOSE_DAYS,
	expired: idleSince,
	keep: (rows, ctx) =>
		repliedSince(
			store,
			rows.map((row) => row._id),
			ctx.cutoff
		),
	model: store.records,
	name: `idle_${store.records.collection.collectionName}`,
	notHeld: () => notReferencedTicket(),
	remove: (ids, filter, ctx) => closeIdleCases(store, ids, filter, ctx),
	writes: ["notifications", store.messages.collection.collectionName],
});

/** Support tickets; an old ticket copied to a record of its own is left as it is. */
export const idleTicketRule: RetentionRule = {
	...idleCaseRule(CASE_STORES.ticket),
	notHeld: async () => ({
		...(await notReferencedTicket()),
		_id: { $nin: await copiedTicketIds() },
	}),
};

/** Every kind that left the tickets. */
export const idleReportRules: readonly RetentionRule[] =
	MOVED_STORES.map(idleCaseRule);
