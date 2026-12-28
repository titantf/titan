// The reward ticket write path: the shared wallet (@hype/db/lib/wallet) with
// the ticket rules on top. Every change is one row of the shared ledger in the
// caller's transaction.
//
// - credit: +n (approvals)
// - debit: -n only when the balance covers it (redemptions), else 409
// - clawback: -n clamped at the balance (reversals); what could not be taken
//   is `meta.shortfall` of the row, the balance never goes below 0
import { DomainError } from "@hype/contracts/errors";
import type { RewardTicketEntryReason } from "@hype/contracts/reward-tickets";
import { LedgerEntryModel, type mongoose } from "@hype/db";
import {
	credit,
	debit,
	getBalances,
	InsufficientFunds,
	type WalletOptions,
} from "@hype/db/lib/wallet";

import { moveOldTickets, ticketMeta } from "./history";

type ClientSession = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

export interface TicketLine {
	actorId?: Id | null;
	meta?: Record<string, unknown> | null;
	note?: string;
	reason: RewardTicketEntryReason;
	refId?: string;
	refType: string;
}

const optionsOf = (
	line: TicketLine,
	session: ClientSession,
	shortfall = 0
): WalletOptions => ({
	meta: ticketMeta({ ...line, shortfall }),
	reason: line.reason,
	ref: { id: line.refId, type: line.refType },
	session,
});

/** Add `amount` (> 0) tickets. Returns the new balance. */
export async function creditTickets(
	userId: Id,
	amount: number,
	line: TicketLine,
	session: ClientSession
): Promise<number> {
	await moveOldTickets(userId, session);
	return await credit(userId, "tickets", amount, optionsOf(line, session));
}

const notEnough = (cause: unknown) =>
	new DomainError(
		409,
		"INSUFFICIENT_TICKETS",
		"You do not have enough tickets.",
		undefined,
		{ cause }
	);

/** Spend `amount` (> 0) tickets; 409 INSUFFICIENT_TICKETS when short. */
export async function debitTickets(
	userId: Id,
	amount: number,
	line: TicketLine,
	session: ClientSession
): Promise<number> {
	await moveOldTickets(userId, session);
	try {
		return await debit(userId, "tickets", amount, optionsOf(line, session));
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			throw notEnough(error);
		}
		throw error;
	}
}

/** A row of 0 tickets, so the history shows a change that moved none. */
export async function noteTickets(
	userId: Id,
	line: TicketLine,
	session: ClientSession,
	shortfall = 0
): Promise<void> {
	const held = (await getBalances(userId, session))?.tickets ?? 0;
	await LedgerEntryModel.create(
		[
			{
				balanceAfter: held,
				currency: "tickets",
				delta: 0,
				meta: optionsOf(line, session, shortfall).meta,
				reason: line.reason,
				refId: line.refId,
				refType: line.refType,
				userId,
			},
		],
		{ session }
	);
}

/**
 * Take back up to `amount` (> 0) tickets; returns how many it took. A player
 * who already spent them all still gets a row, of 0 tickets, so the reversal
 * is in the history.
 */
export async function clawbackTickets(
	userId: Id,
	amount: number,
	line: TicketLine,
	session: ClientSession
): Promise<number> {
	await moveOldTickets(userId, session);
	const held = (await getBalances(userId, session))?.tickets ?? 0;
	const taken = Math.min(held, amount);
	const shortfall = amount - taken;
	if (taken > 0) {
		await debit(userId, "tickets", taken, optionsOf(line, session, shortfall));
	} else {
		await noteTickets(userId, line, session, shortfall);
	}
	return taken;
}
