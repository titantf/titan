// The player contract lifecycle job (every 5 minutes, idempotent: each step
// is a conditional flip in its own transaction, so a repeated or concurrent
// run changes nothing twice):
// 1. pending for 72 hours without a review: rejected, full refund;
// 2. live past its end, or every slot paid: ended (offers removed);
// 3. live: slots of runs past their time limit are offered again;
// 4. ended, with a run finished 30 days ago that nobody turned in: the player
//    is paid by itself, or the slot is given back (./auto-claim.ts);
// 5. ended and no run can still be paid: the unpaid escrow and the reward
//    items still held go back to the author, who is notified.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import { type mongoose, PlayerContractModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { payUnclaimedRuns } from "./auto-claim";
import { settleContract } from "./money";
import { notifyPlayerContract } from "./notify";
import { countPayableRuns, syncOffers } from "./slots";
import { closeContract } from "./state";

type Id = mongoose.Types.ObjectId;

const HOUR_MS = 3_600_000;
const BATCH = 200;

export interface LifecycleResult {
	/** Finished runs nobody turned in that were paid by themselves. */
	autoPaid: number;
	ended: number;
	expired: number;
	failed: number;
	reoffered: number;
	/** Finished runs that could not be paid: their slot goes back to the author. */
	returned: number;
	settled: number;
}

/**
 * Runs `step` for each contract, and adds up what it did. One that fails (its
 * author's account is gone, for example) does not stop the others.
 */
async function each(
	filter: Record<string, unknown>,
	step: (id: Id) => Promise<boolean | number>,
	limit = BATCH
): Promise<{ done: number; failed: number }> {
	const rows = await PlayerContractModel.find(filter, { _id: 1 })
		.sort({ _id: 1 })
		.limit(limit)
		.lean();
	let done = 0;
	let failed = 0;
	for (const { _id } of rows) {
		try {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per contract
			done += Number(await step(_id));
		} catch (error) {
			failed += 1;
			logEvent(
				"error",
				{ action: "player_contracts.lifecycle", playerContractId: String(_id) },
				error
			);
		}
	}
	return { done, failed };
}

const expire = (id: Id, now: Date): Promise<boolean> =>
	withTransaction(async (session) => {
		const pc = await closeContract(id, ["pending"], "rejected", now, session, {
			reason: `Not reviewed within ${L.reviewTimeoutHours} hours`,
			reviewerName: "System",
		});
		if (!pc) {
			return false;
		}
		const { cents, items } = await settleContract(
			id,
			now,
			{ refundFee: true },
			session
		);
		await notifyPlayerContract(
			pc.authorId,
			pc,
			{ kind: "expired", refundCents: cents, refundItems: items },
			session
		);
		return true;
	});

const end = (id: Id, now: Date): Promise<boolean> =>
	withTransaction(
		async (session) =>
			(await closeContract(id, ["live"], "ended", now, session)) !== null
	);

/** Settle one ended contract when none of its runs can still be paid. */
export async function settleIfDone(pcId: Id, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const pc = await PlayerContractModel.findOneAndUpdate(
			{ _id: pcId, settledAt: null, status: "ended" },
			{ $inc: { rev: 1 } },
			{ session }
		).lean();
		if (!pc) {
			return false;
		}
		if (
			(await countPayableRuns(pc.contractId, pc.runLimitHours, now, session)) >
			0
		) {
			return false;
		}
		const { cents, items } = await settleContract(
			pcId,
			now,
			{ refundFee: false },
			session
		);
		await notifyPlayerContract(
			pc.authorId,
			pc,
			{
				kind: "settled",
				refundCents: cents,
				refundItems: items,
				slotsLeft: pc.slots - pc.completions,
			},
			session
		);
		return true;
	});
}

export async function runPlayerContractLifecycle(
	now = new Date()
): Promise<LifecycleResult> {
	const waitingSince = new Date(now.getTime() - L.reviewTimeoutHours * HOUR_MS);
	const expired = await each(
		{ createdAt: { $lte: waitingSince }, status: "pending" },
		(id) => expire(id, now)
	);
	const ended = await each(
		{
			$or: [
				{ endsAt: { $lte: now } },
				{ $expr: { $gte: ["$completions", "$slots"] } },
			],
			status: "live",
		},
		(id) => end(id, now)
	);
	const reoffered = await each(
		{ endsAt: { $gt: now }, status: "live" },
		(id) => withTransaction((session) => syncOffers(id, now, session)),
		BATCH * 5
	);
	// Before the settle step: a contract whose last run this closes settles now.
	const unclaimed = await payUnclaimedRuns(now);
	const settled = await each({ settledAt: null, status: "ended" }, (id) =>
		settleIfDone(id, now)
	);
	return {
		autoPaid: unclaimed.autoPaid,
		ended: ended.done,
		expired: expired.done,
		failed:
			expired.failed +
			ended.failed +
			reoffered.failed +
			unclaimed.failed +
			settled.failed,
		reoffered: reoffered.done,
		returned: unclaimed.returned,
		settled: settled.done,
	};
}
