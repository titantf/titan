// Open support tickets with no reply from anyone (the author, staff or anyone
// else) for 12 months are closed, not deleted (CEO decision, 7 Dec 2026). The
// sweep posts a closing note to the author on the ticket, as the site's
// support sender (support/people.ts SITE_AUTHOR_ID, a staff reply), through
// the same writes as a staff "Post & Close" (support/ticket-replies.ts): the
// close is dated like a staff close, and the closed-ticket rule
// (./ticket-rule) counts its 2 years from it.
//
// Idle: not closed, made before the cutoff, and no reply since: neither its
// `lastReplyAt` nor any of its reply rows is newer (an imported ticket may
// have reply rows but no `lastReplyAt`). Never closed by this rule, whatever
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
import type { mongoose } from "@hype/db";
import { SupportReplyModel, SupportTicketModel, TICKET_STATUS } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { notifyUser } from "../support/notify";
import { SITE_AUTHOR_ID } from "../support/people";
import {
	supportReplyNotification,
	writeTicketReply,
} from "../support/ticket-replies";
import { IDLE_TICKET_CLOSE_DAYS } from "./periods";
import type {
	Filter,
	RemoveResult,
	RetentionRule,
	Row,
	RuleContext,
} from "./rule";
import { notReferencedTicket } from "./ticket-parts";

type Id = mongoose.Types.ObjectId;

/** The note posted on the ticket as it closes (CEO wording, 7 Dec 2026). */
export const IDLE_TICKET_CLOSING_NOTE =
	"Closed after 12 months without activity. Open a new ticket if you still need help.";

const replies = SupportReplyModel.collection;
const tickets = SupportTicketModel.collection;

/** Open tickets made before `cutoff` whose last reply, if any, is older. */
const idleSince = (cutoff: Date): Filter => ({
	createdAt: { $lt: cutoff },
	lastReplyAt: { $not: { $gte: cutoff } },
	status: { $ne: TICKET_STATUS.closed },
});

/** Which of `ticketIds` have a reply row made at or after `cutoff`. */
async function repliedSince(
	ticketIds: readonly Id[],
	cutoff: Date,
	session?: mongoose.mongo.ClientSession
): Promise<Set<string>> {
	const ids = await replies.distinct(
		"ticketId",
		{ createdAt: { $gte: cutoff }, ticketId: { $in: [...ticketIds] } },
		session ? { session } : {}
	);
	return new Set(ids.map(String));
}

const keepReplied = (rows: Row[], ctx: RuleContext) =>
	repliedSince(
		rows.map((row) => row._id),
		ctx.cutoff
	);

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
 * throw would fail the rule, leave the rest of the batch untold and stop the
 * steps of the run that come after the rules. A ticket without an author is
 * skipped; a notification that fails is logged, and the next author is still
 * told.
 */
async function notifyAuthors(closed: readonly IdleTicket[]): Promise<void> {
	for (const ticket of closed) {
		if (!ticket.userId) {
			continue;
		}
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one notification at a time keeps the load low
			await notifyUser(ticket.userId, supportReplyNotification(ticket.number));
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
async function closeIdleTickets(
	ids: Id[],
	filter: Filter,
	ctx: RuleContext
): Promise<RemoveResult> {
	const closed = await withTransaction(async (session) => {
		const still = (await tickets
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
					ticketId: ticket._id,
				},
				session
			);
		}
		return idle;
	});
	await notifyAuthors(closed);
	return { deleted: closed.length };
}

export const idleTicketRule: RetentionRule = {
	action: "close",
	ageField: "_id",
	days: IDLE_TICKET_CLOSE_DAYS,
	expired: idleSince,
	keep: keepReplied,
	model: SupportTicketModel,
	name: "idle_support_tickets",
	notHeld: () => notReferencedTicket(),
	remove: closeIdleTickets,
	writes: ["notifications", "support_replies"],
};
