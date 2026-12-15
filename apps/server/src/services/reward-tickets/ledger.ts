// The reward ticket write path. Every balance change goes through here and
// writes one append-only `reward_ticket_entries` row in the caller's
// transaction, so the ledger always adds up to the balance.
//
// - credit: +n (approvals, staff grants)
// - debit: -n only when the balance covers it (redemptions), else 409
// - clawback: -n clamped at the balance (reversals, staff removals); what
//   could not be taken is recorded as `shortfall`, the balance never goes
//   below 0
import { DomainError } from "@hype/contracts/errors";
import type { RewardTicketEntryReason } from "@hype/contracts/reward-tickets";
import {
	type mongoose,
	RewardTicketEntryModel,
	RewardTicketWalletModel,
} from "@hype/db";

type ClientSession = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

export interface TicketLine {
	actorId?: Id | null;
	meta?: Record<string, unknown> | null;
	note?: string;
	reason: RewardTicketEntryReason;
	refId?: string | null;
	refType?: string | null;
}

export interface TicketChange {
	balance: number;
	/** Signed change applied. */
	delta: number;
	shortfall: number;
}

async function writeEntry(
	userId: Id,
	delta: number,
	balanceAfter: number,
	shortfall: number,
	line: TicketLine,
	session: ClientSession
): Promise<void> {
	await RewardTicketEntryModel.create(
		[
			{
				actorId: line.actorId ?? null,
				balanceAfter,
				delta,
				meta: line.meta ?? null,
				note: line.note ?? "",
				reason: line.reason,
				refId: line.refId ?? null,
				refType: line.refType ?? null,
				shortfall,
				userId,
			},
		],
		{ session }
	);
}

/** Add `amount` (> 0) tickets. */
export async function creditTickets(
	userId: Id,
	amount: number,
	line: TicketLine,
	session: ClientSession
): Promise<TicketChange> {
	const wallet = await RewardTicketWalletModel.findOneAndUpdate(
		{ userId },
		{ $inc: { balance: amount, earned: amount } },
		{ returnDocument: "after", session, upsert: true }
	).lean<{ balance: number }>();
	const balance = wallet?.balance ?? amount;
	await writeEntry(userId, amount, balance, 0, line, session);
	return { balance, delta: amount, shortfall: 0 };
}

/** Spend `amount` (> 0) tickets; 409 INSUFFICIENT_TICKETS when short. */
export async function debitTickets(
	userId: Id,
	amount: number,
	line: TicketLine,
	session: ClientSession
): Promise<TicketChange> {
	const wallet = await RewardTicketWalletModel.findOneAndUpdate(
		{ balance: { $gte: amount }, userId },
		{ $inc: { balance: -amount, spent: amount } },
		{ returnDocument: "after", session }
	).lean<{ balance: number }>();
	if (!wallet) {
		throw new DomainError(
			409,
			"INSUFFICIENT_TICKETS",
			"You do not have enough tickets."
		);
	}
	await writeEntry(userId, -amount, wallet.balance, 0, line, session);
	return { balance: wallet.balance, delta: -amount, shortfall: 0 };
}

/**
 * Take back up to `amount` (> 0) tickets. `earned` drops by the full amount
 * for reversals (`unearn`), so it stays the net of approvals.
 */
export async function clawbackTickets(
	userId: Id,
	amount: number,
	line: TicketLine,
	session: ClientSession,
	{ unearn = false }: { unearn?: boolean } = {}
): Promise<TicketChange> {
	const before = await RewardTicketWalletModel.findOneAndUpdate(
		{ userId },
		[
			{
				$set: {
					balance: { $max: [{ $subtract: ["$balance", amount] }, 0] },
					earned: unearn
						? { $max: [{ $subtract: ["$earned", amount] }, 0] }
						: "$earned",
				},
			},
		],
		{ returnDocument: "before", session, updatePipeline: true }
	).lean<{ balance: number }>();
	const had = before?.balance ?? 0;
	const taken = Math.min(had, amount);
	const balance = had - taken;
	const shortfall = amount - taken;
	const delta = taken > 0 ? -taken : 0;
	await writeEntry(userId, delta, balance, shortfall, line, session);
	return { balance, delta, shortfall };
}
