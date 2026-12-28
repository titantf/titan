// Every gem that player hire moves, with its ledger reason. Each helper runs
// inside the caller's transaction, right after the conditional flip that
// makes it happen exactly once:
//   hire.hold     hirer -> held, when the job is accepted
//   hire.payout   held -> target, minus the fee, when it ends
//   hire.refund   held -> hirer, the minutes nobody worked, when it ends
// A refund pays what the hirer still owes first (../tradebot/collect-debt.ts).
// The fee has no row of its own: it is the part of the hold that is never
// paid out, and the job keeps it in `feeGems`. No gems are made here.
import { type HireSplit, hireSplit } from "@hype/contracts/hire-rules";
import type { mongoose } from "@hype/db";
import { applyDeltas, InsufficientFunds } from "@hype/db/lib/wallet";

import { collectDebt } from "../tradebot/collect-debt";
import { hireError } from "./errors";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

export const HIRE_LEDGER = {
	hold: "hire.hold",
	payout: "hire.payout",
	refund: "hire.refund",
} as const;

const ref = (jobId: Id) => ({ id: jobId, type: "HireJob" });

export const gemsText = (gems: number) =>
	`${gems.toLocaleString("en-US")} gem${gems === 1 ? "" : "s"}`;

/** Take the whole price from the hirer. Returns their gems after it. */
export async function holdGems(
	job: { _id: Id; hirerId: Id },
	gems: number,
	session: Session
): Promise<number> {
	try {
		const after = await applyDeltas(
			job.hirerId,
			{ gems: -gems },
			{ reason: HIRE_LEDGER.hold, ref: ref(job._id), session }
		);
		return after.gems;
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			throw hireError(
				"insufficientFunds",
				`This job costs ${gemsText(gems)} and the hirer does not have enough.`,
				{ cause: error }
			);
		}
		throw error;
	}
}

/** Balances after a settlement, for the players whose gems changed. */
export interface Paid {
	/** How many of the refunded gems paid what the hirer still owed. */
	debtPaid: number;
	hirerGems: number | null;
	split: HireSplit;
	targetGems: number | null;
}

interface SettledJob {
	_id: Id;
	feePercent: number;
	hirerId: Id;
	minutes: number;
	pricePerMinute: number;
	targetId: Id;
	workedSeconds: number;
}

/** Share the held gems of a job that was just flipped to done. */
export async function shareGems(
	job: SettledJob,
	session: Session
): Promise<Paid> {
	const split = hireSplit(job);
	const meta = { feeGems: split.feeGems, minutes: split.workedMinutes };
	let targetGems: number | null = null;
	let hirerGems: number | null = null;
	let debtPaid = 0;
	if (split.paidGems > 0) {
		const after = await applyDeltas(
			job.targetId,
			{ gems: split.paidGems },
			{ meta, reason: HIRE_LEDGER.payout, ref: ref(job._id), session }
		);
		targetGems = after.gems;
	}
	if (split.refundedGems > 0) {
		const after = await applyDeltas(
			job.hirerId,
			{ gems: split.refundedGems },
			{ meta, reason: HIRE_LEDGER.refund, ref: ref(job._id), session }
		);
		debtPaid = await collectDebt(job.hirerId, split.refundedGems, session);
		hirerGems = after.gems - debtPaid;
	}
	return { debtPaid, hirerGems, split, targetGems };
}
