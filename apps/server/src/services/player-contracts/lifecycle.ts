// The player contract lifecycle job (every 5 minutes, idempotent: each step
// is a conditional flip in its own transaction, so a repeated or concurrent
// run changes nothing twice):
// 1. pending for 72 hours without a review: rejected, full refund;
// 2. live past its end, or every slot paid: ended (offers removed);
// 3. live: slots of runs past their time limit are offered again;
// 4. ended and no run can still be paid: the unpaid escrow and the reward
//    items still held go back to the author, who is notified.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import { type mongoose, PlayerContractModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { settleContract } from "./money";
import { notifyPlayerContract } from "./notify";
import { countPayableRuns, syncOffers } from "./slots";
import { closeContract } from "./state";

type Id = mongoose.Types.ObjectId;

const HOUR_MS = 3_600_000;
const BATCH = 200;

export interface LifecycleResult {
	ended: number;
	expired: number;
	reoffered: number;
	settled: number;
}

async function expirePending(now: Date): Promise<number> {
	const due = await PlayerContractModel.find(
		{
			createdAt: {
				$lte: new Date(now.getTime() - L.reviewTimeoutHours * HOUR_MS),
			},
			status: "pending",
		},
		{ _id: 1 }
	)
		.limit(BATCH)
		.lean();
	let n = 0;
	for (const { _id } of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per contract
		const done = await withTransaction(async (session) => {
			const pc = await closeContract(
				_id,
				["pending"],
				"rejected",
				now,
				session,
				{
					reason: `Not reviewed within ${L.reviewTimeoutHours} hours`,
					reviewerName: "System",
				}
			);
			if (!pc) {
				return false;
			}
			const { cents, items } = await settleContract(
				_id,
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
		n += done ? 1 : 0;
	}
	return n;
}

async function endLive(now: Date): Promise<number> {
	const due = await PlayerContractModel.find(
		{
			$or: [
				{ endsAt: { $lte: now } },
				{ $expr: { $gte: ["$completions", "$slots"] } },
			],
			status: "live",
		},
		{ _id: 1 }
	)
		.limit(BATCH)
		.lean();
	let n = 0;
	for (const { _id } of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per contract
		const pc = await withTransaction((session) =>
			closeContract(_id, ["live"], "ended", now, session)
		);
		n += pc ? 1 : 0;
	}
	return n;
}

async function reofferLive(now: Date): Promise<number> {
	const live = await PlayerContractModel.find(
		{ endsAt: { $gt: now }, status: "live" },
		{ _id: 1 }
	)
		.limit(BATCH * 5)
		.lean();
	let n = 0;
	for (const { _id } of live) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per contract
		n += await withTransaction((session) => syncOffers(_id, now, session));
	}
	return n;
}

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
			{ kind: "settled", refundCents: cents, refundItems: items },
			session
		);
		return true;
	});
}

async function settleEnded(now: Date): Promise<number> {
	const due = await PlayerContractModel.find(
		{ settledAt: null, status: "ended" },
		{ _id: 1 }
	)
		.limit(BATCH)
		.lean();
	let n = 0;
	for (const { _id } of due) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per contract
		n += (await settleIfDone(_id, now)) ? 1 : 0;
	}
	return n;
}

export async function runPlayerContractLifecycle(
	now = new Date()
): Promise<LifecycleResult> {
	const expired = await expirePending(now);
	const ended = await endLive(now);
	const reoffered = await reofferLive(now);
	const settled = await settleEnded(now);
	return { ended, expired, reoffered, settled };
}
