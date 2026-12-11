// Every credit movement of player contracts, with its ledger reason. Each
// helper runs inside the caller's transaction, right after the conditional
// state flip that makes it happen exactly once:
//   player_contract.fund    author -> escrow (the pool), at create
//   player_contract.fee     author -> burned (listing fee), at create
//   player_contract.payout  escrow -> completer, at turn-in
//   player_contract.refund  escrow (and on rejection the fee) -> author
// No credits are minted: every payout or refund was paid in by the author.
import type { mongoose } from "@hype/db";
import { PlayerContractModel } from "@hype/db";
import { applyDeltas, InsufficientFunds } from "@hype/db/lib/wallet";

import { PlayerContractError } from "./errors";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export const LEDGER_REASONS = {
	fee: "player_contract.fee",
	fund: "player_contract.fund",
	payout: "player_contract.payout",
	refund: "player_contract.refund",
} as const;

const ref = (playerContractId: Id) => ({
	id: playerContractId,
	type: "PlayerContract",
});

const usd = (cents: number) =>
	`$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2 })}`;

/** Take the pool and the fee from the author (two ledger rows). Returns the balance after. */
export async function fundContract(
	authorId: Id,
	playerContractId: Id,
	amounts: { feeCents: number; poolCents: number },
	session: Session
): Promise<number> {
	try {
		await applyDeltas(
			authorId,
			{ credits: -amounts.poolCents },
			{ reason: LEDGER_REASONS.fund, ref: ref(playerContractId), session }
		);
		const after = await applyDeltas(
			authorId,
			{ credits: -amounts.feeCents },
			{ reason: LEDGER_REASONS.fee, ref: ref(playerContractId), session }
		);
		return after.credits;
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			// biome-ignore lint/style/useErrorCause: the cause goes in DomainError's options argument
			throw new PlayerContractError(
				402,
				"INSUFFICIENT_FUNDS",
				`This job costs ${usd(amounts.poolCents + amounts.feeCents)} and you do not have enough credits.`,
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

/**
 * Take `cents` out of the escrow (conditional: never below zero). Returns
 * false when the escrow does not hold that much.
 */
export async function takeFromEscrow(
	playerContractId: Id,
	cents: number,
	inc: Record<string, number>,
	session: Session,
	set: Record<string, unknown> = {}
): Promise<boolean> {
	if (cents <= 0) {
		return true;
	}
	const res = await PlayerContractModel.updateOne(
		{ _id: playerContractId, escrowCents: { $gte: cents } },
		{
			$inc: { escrowCents: -cents, rev: 1, ...inc },
			...(Object.keys(set).length > 0 ? { $set: set } : {}),
		},
		{ session }
	);
	return res.modifiedCount === 1;
}

/** Pay a completer from the escrow. Returns the completer's balance, or null when the escrow is short. */
export async function payFromEscrow(
	playerContractId: Id,
	completerId: Id,
	cents: number,
	meta: Record<string, unknown>,
	session: Session
): Promise<number | null> {
	const taken = await takeFromEscrow(
		playerContractId,
		cents,
		{ completions: 1, paidCents: cents },
		session
	);
	if (!taken) {
		return null;
	}
	const after = await applyDeltas(
		completerId,
		{ credits: cents },
		{ meta, reason: LEDGER_REASONS.payout, ref: ref(playerContractId), session }
	);
	return after.credits;
}

/**
 * Settle a contract: give the whole unpaid escrow (and, for a rejection, the
 * fee) back to the author and mark it settled. Exactly once: the flip is
 * conditional on `settledAt` being unset and the escrow still holding the
 * amount read in this transaction. Returns the cents refunded.
 */
export async function settleContract(
	playerContractId: Id,
	now: Date,
	opts: { refundFee: boolean },
	session: Session
): Promise<number> {
	const pc = await PlayerContractModel.findOne(
		{ _id: playerContractId, settledAt: null },
		{ authorId: 1, escrowCents: 1, feeCents: 1, feeRefundedCents: 1 },
		{ session }
	).lean();
	if (!pc) {
		return 0;
	}
	const escrow = pc.escrowCents;
	const fee = opts.refundFee ? pc.feeCents - (pc.feeRefundedCents ?? 0) : 0;
	const flipped = await PlayerContractModel.updateOne(
		{ _id: pc._id, escrowCents: { $gte: escrow }, settledAt: null },
		{
			$inc: {
				escrowCents: -escrow,
				feeRefundedCents: fee,
				refundedCents: escrow,
				rev: 1,
			},
			$set: { settledAt: now },
		},
		{ session }
	);
	if (flipped.modifiedCount !== 1) {
		throw new PlayerContractError(
			409,
			"PLAYER_CONTRACT_WRONG_STATE",
			"This job changed while it was being settled. Try again."
		);
	}
	const total = escrow + fee;
	if (total > 0) {
		await applyDeltas(
			pc.authorId,
			{ credits: total },
			{
				meta: { escrowCents: escrow, feeCents: fee },
				reason: LEDGER_REASONS.refund,
				ref: ref(pc._id),
				session,
			}
		);
	}
	return total;
}

export { usd };
