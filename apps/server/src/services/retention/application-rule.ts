// Staff applications, 366 days after they were decided, with their player
// votes and the support ticket each one points at (and that ticket's replies
// and report rows).
//
// An application has no decision field and no decided-at date: staff accept
// or reject one by closing its ticket, and nothing records which. So
// "decided" is "its ticket is closed", and the decision is dated like any
// close (./ticket-parts): no earlier than the ticket's last write
// (`updatedAt`, the last status change or later), its last reply and its
// `_id`. The application's own `_id` must be older than the cutoff too.
//
// Never deleted, whatever their age: undecided applications (ticket still
// open), applications whose ticket is missing (nothing says they were
// decided), applications of held players, applications whose ticket names a
// held player, and applications whose ticket a payment or a sponsorship
// request also points at.
import {
	mongoose,
	SponsorshipRequestModel,
	StaffApplicationModel,
	StaffApplicationVoteModel,
	StartupOrderModel,
	SupportTicketModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { notHeldPlayer } from "./hold-filters";
import { DECIDED_APPLICATION_RETENTION_DAYS } from "./periods";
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
	idBefore,
	TICKET_TEXT_PROJECTION,
	ticketsNamingHeld,
	ticketsPointedAtBy,
} from "./ticket-parts";

type Id = mongoose.Types.ObjectId;

interface ApplicationRow {
	_id: Id;
	ticketId?: unknown;
}

const applications = StaffApplicationModel.collection;
const tickets = SupportTicketModel.collection;
const votes = StaffApplicationVoteModel.collection;

const isId = (value: unknown): value is Id =>
	value instanceof mongoose.mongo.ObjectId;

const ticketIdsOf = (rows: readonly ApplicationRow[]): Id[] =>
	rows.map((row) => row.ticketId).filter(isId);

const notHeldApplicant = ({ holds }: RuleContext): Filter =>
	notHeldPlayer(holds, { steamId: "steamId", users: ["userId"] });

/**
 * Tickets that may go with their application now: closed before the cutoff,
 * not a held player's, and pointed at by no payment or sponsorship request.
 */
async function decidedTicketFilter(ctx: RuleContext): Promise<Filter> {
	const pointedAt = await ticketsPointedAtBy([
		StartupOrderModel,
		SponsorshipRequestModel,
	]);
	return {
		$and: [
			closedBefore(ctx.cutoff),
			notHeldApplicant(ctx),
			{ _id: { $nin: pointedAt } },
		],
	};
}

/** Ids of the applications in a batch whose ticket does not let them go. */
async function keepUndecided(rows: Row[], ctx: RuleContext) {
	const batch = rows as unknown as ApplicationRow[];
	const decided = (await tickets
		.find(
			{
				$and: [
					{ _id: { $in: ticketIdsOf(batch) } },
					await decidedTicketFilter(ctx),
				],
			},
			{ projection: TICKET_TEXT_PROJECTION }
		)
		.toArray()) as unknown as TicketRow[];
	const naming = await ticketsNamingHeld(decided, ctx);
	const free = new Set(
		decided.map((t) => String(t._id)).filter((id) => !naming.has(id))
	);
	return new Set(
		batch
			.filter((row) => !free.has(String(row.ticketId)))
			.map((row) => String(row._id))
	);
}

async function countDependents(ids: Id[]) {
	const rows = (await applications
		.find({ _id: { $in: ids } }, { projection: { ticketId: 1 } })
		.toArray()) as ApplicationRow[];
	const ticketIds = ticketIdsOf(rows);
	const [voteCount, ticketCount, ticketDependents] = await Promise.all([
		votes.countDocuments({ applicationId: { $in: ids } }),
		tickets.countDocuments({ _id: { $in: ticketIds } }),
		countTicketDependents(ticketIds),
	]);
	return {
		staff_application_votes: voteCount,
		support_tickets: ticketCount,
		...ticketDependents,
	};
}

/**
 * One transaction: re-read which of `ids` still match and whose ticket is
 * still decided before the cutoff (a reply reopens it), then delete their
 * votes, the applications, and their tickets with replies and report rows.
 */
async function removeApplications(
	ids: Id[],
	filter: Filter,
	ctx: RuleContext
): Promise<RemoveResult> {
	const ticketFilter = await decidedTicketFilter(ctx);
	return withTransaction(async (session): Promise<RemoveResult> => {
		const rows = (await applications
			.find(
				{ $and: [{ _id: { $in: ids } }, filter] },
				{ projection: { ticketId: 1 }, session }
			)
			.toArray()) as ApplicationRow[];
		const still = await tickets
			.find(
				{ $and: [{ _id: { $in: ticketIdsOf(rows) } }, ticketFilter] },
				{ projection: { _id: 1 }, session }
			)
			.toArray();
		const decided = new Set(still.map((t) => String(t._id)));
		const doomed = rows.filter((row) => decided.has(String(row.ticketId)));
		if (doomed.length === 0) {
			return { deleted: 0, dependents: {} };
		}
		const applicationIds = doomed.map((row) => row._id);
		const deletedVotes = await votes.deleteMany(
			{ applicationId: { $in: applicationIds } },
			{ session }
		);
		const deleted = await applications.deleteMany(
			{ _id: { $in: applicationIds } },
			{ session }
		);
		const ticketCounts = await deleteTicketsWithDependents(
			ticketIdsOf(doomed),
			session
		);
		return {
			deleted: deleted.deletedCount,
			dependents: {
				staff_application_votes: deletedVotes.deletedCount,
				...ticketCounts,
			},
		};
	});
}

export const decidedApplicationRule: RetentionRule = {
	ageField: "_id",
	countDependents,
	dependents: [
		"staff_application_votes",
		"support_replies",
		"support_reports",
		"support_tickets",
	],
	days: DECIDED_APPLICATION_RETENTION_DAYS,
	expired: (cutoff) => ({ _id: { $lt: idBefore(cutoff) } }),
	keep: keepUndecided,
	model: StaffApplicationModel,
	notHeld: notHeldApplicant,
	projection: { ticketId: 1 },
	remove: removeApplications,
};
