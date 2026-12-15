// Ticket grants for staff approvals, keyed on the approved thing: a report
// (support ticket number) or a workshop submission (its id). One
// `reward_ticket_grants` row per source makes the grant idempotent:
// approving again while it stands grants nothing; a reversal takes the
// tickets back with a negative ledger row and lets a later approval grant
// again. Always runs in the caller's transaction.
import {
	type mongoose,
	RewardTicketGrantModel,
	type RewardTicketSource,
} from "@hype/db";

import { clawbackTickets, creditTickets } from "./ledger";

type ClientSession = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

const REASONS = {
	report: { approve: "report.approved", reverse: "report.reversed" },
	workshop: { approve: "workshop.accepted", reverse: "workshop.reversed" },
} as const;

export interface GrantRow {
	active?: boolean;
	amount?: number;
	approvedAt?: Date | null;
	reversedAt?: Date | null;
	userId?: unknown;
}

export async function findGrant(
	source: RewardTicketSource,
	sourceId: string,
	session?: ClientSession
): Promise<GrantRow | null> {
	return await RewardTicketGrantModel.findOne({ source, sourceId })
		.session(session ?? null)
		.lean<GrantRow>();
}

/**
 * Credit `amount` tickets to `userId` for `source`/`sourceId`, once. Returns
 * the tickets credited, or null when the approval already stands.
 */
export async function grantForApproval(
	{
		actorId,
		amount,
		source,
		sourceId,
		userId,
	}: {
		actorId: Id;
		amount: number;
		source: RewardTicketSource;
		sourceId: string;
		userId: Id;
	},
	session: ClientSession
): Promise<number | null> {
	const existing = await RewardTicketGrantModel.findOne(
		{ source, sourceId },
		{ active: 1 }
	)
		.session(session)
		.lean<{ _id: unknown; active?: boolean }>();
	if (existing?.active) {
		return null;
	}
	const set = {
		active: true,
		amount,
		approvedAt: new Date(),
		approvedBy: actorId,
		reversedAt: null,
		reversedBy: null,
		userId,
	};
	if (existing) {
		const res = await RewardTicketGrantModel.updateOne(
			{ _id: existing._id, active: { $ne: true } },
			{ $set: set },
			{ session }
		);
		if (res.modifiedCount === 0) {
			return null;
		}
	} else {
		await RewardTicketGrantModel.create([{ ...set, source, sourceId }], {
			session,
		});
	}
	if (amount <= 0) {
		return 0;
	}
	await creditTickets(
		userId,
		amount,
		{
			actorId,
			reason: REASONS[source].approve,
			refId: sourceId,
			refType: source,
		},
		session
	);
	return amount;
}

/**
 * Reverse a standing approval: take its tickets back (clamped at the
 * balance, shortfall recorded). Returns the tickets the approval had
 * granted, or null when there was no standing approval.
 */
export async function reverseApproval(
	{
		actorId,
		note,
		source,
		sourceId,
	}: {
		actorId: Id;
		note?: string;
		source: RewardTicketSource;
		sourceId: string;
	},
	session: ClientSession
): Promise<number | null> {
	const grant = await RewardTicketGrantModel.findOneAndUpdate(
		{ active: true, source, sourceId },
		{ $set: { active: false, reversedAt: new Date(), reversedBy: actorId } },
		{ returnDocument: "before", session }
	).lean<{ amount?: number; userId: mongoose.Types.ObjectId }>();
	if (!grant) {
		return null;
	}
	const amount = grant.amount ?? 0;
	if (amount <= 0) {
		return 0;
	}
	await clawbackTickets(
		grant.userId,
		amount,
		{
			actorId,
			note: note ?? "",
			reason: REASONS[source].reverse,
			refId: sourceId,
			refType: source,
		},
		session,
		{ unearn: true }
	);
	return amount;
}
