// Every credit movement of player contracts, with its ledger reason. Each
// helper runs inside the caller's transaction, right after the conditional
// state flip that makes it happen exactly once:
//   player_contract.fund    author -> escrow (the pool), at create
//   player_contract.fee     author -> burned (listing fee), at create
//   player_contract.payout  escrow -> completer, at turn-in
//   player_contract.refund  escrow (and on rejection the fee) -> author
// No credits are minted: every payout or refund was paid in by the author.
// The author's reward items (#1496) follow the same steps: held at create and
// paid at turn-in (./items.ts), and what is left goes back when it settles.
import { type mongoose, PlayerContractModel } from "@hype/db";
import { applyDeltas, InsufficientFunds } from "@hype/db/lib/wallet";

import { returnPot } from "../item-rewards/pot";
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

/** What holds the author's reward items of a contract. */
export const potOf = (playerContractId: Id) => ({
	refId: playerContractId,
	refType: "PlayerContract",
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
		// Items only: there is no pool to pay in.
		if (amounts.poolCents > 0) {
			await applyDeltas(
				authorId,
				{ credits: -amounts.poolCents },
				{ reason: LEDGER_REASONS.fund, ref: ref(playerContractId), session }
			);
		}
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
				`This contract costs ${usd(amounts.poolCents + amounts.feeCents)} and you do not have enough credits.`,
				undefined,
				{ cause: error }
			);
		}
		throw error;
	}
}

/**
 * Take `cents` out of the escrow (conditional: never below zero, never after
 * the contract was settled) and count `inc` with it. 0 cents (a reward of
 * items only) is written too, so it counts and conflicts like any payout.
 * Returns false when the escrow does not hold that much.
 */
export async function takeFromEscrow(
	playerContractId: Id,
	cents: number,
	inc: Record<string, number>,
	session: Session
): Promise<boolean> {
	if (cents < 0) {
		return false;
	}
	const res = await PlayerContractModel.updateOne(
		{
			_id: playerContractId,
			escrowCents: { $gte: cents },
			settledAt: null,
		},
		{ $inc: { escrowCents: -cents, rev: 1, ...inc } },
		{ session }
	);
	return res.modifiedCount === 1;
}

/**
 * Pay a completer from the escrow. Returns the completer's balance after it
 * (`credits` null: nothing to pay in credits), or null when the escrow is short.
 */
export async function payFromEscrow(
	playerContractId: Id,
	completerId: Id,
	cents: number,
	meta: Record<string, unknown>,
	session: Session
): Promise<{ credits: number | null } | null> {
	const taken = await takeFromEscrow(
		playerContractId,
		cents,
		{ completions: 1, paidCents: cents },
		session
	);
	if (!taken) {
		return null;
	}
	if (cents === 0) {
		return { credits: null };
	}
	const after = await applyDeltas(
		completerId,
		{ credits: cents },
		{ meta, reason: LEDGER_REASONS.payout, ref: ref(playerContractId), session }
	);
	return { credits: after.credits };
}

/** What a settlement gave back to the author. */
export interface Settled {
	cents: number;
	/** Held copies that are in the author's inventory again. */
	items: number;
}

/**
 * Settle a contract: give the whole unpaid escrow (and, for a rejection, the
 * fee) and every item still held back to the author and mark it settled.
 * Exactly once: the flip is conditional on `settledAt` being unset and the
 * escrow still holding the amount read in this transaction.
 */
export async function settleContract(
	playerContractId: Id,
	now: Date,
	opts: { refundFee: boolean },
	session: Session
): Promise<Settled> {
	const pc = await PlayerContractModel.findOne(
		{ _id: playerContractId, settledAt: null },
		{
			authorId: 1,
			escrowCents: 1,
			feeCents: 1,
			feeRefundedCents: 1,
			itemsHeld: 1,
		},
		{ session }
	).lean();
	if (!pc) {
		return { cents: 0, items: 0 };
	}
	const items = pc.itemsHeld ? await returnPot(potOf(pc._id), session) : 0;
	const escrow = pc.escrowCents;
	const fee = opts.refundFee ? pc.feeCents - (pc.feeRefundedCents ?? 0) : 0;
	const flipped = await PlayerContractModel.updateOne(
		{ _id: pc._id, escrowCents: { $gte: escrow }, settledAt: null },
		{
			$inc: {
				escrowCents: -escrow,
				feeRefundedCents: fee,
				itemsReturned: items,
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
			"This contract changed while it was being settled. Try again."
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
	return { cents: total, items };
}

export { usd };
