// The end of a job (#1758), whatever ended it: full time, one of the two,
// staff, or nobody coming back. The flip of `open` lets it happen once; the
// payout, the refund and the messages are part of the same transaction.
import { type HireEnd, hireSplit } from "@hype/contracts/hire-rules";
import { HireJobModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { shareGems } from "./money";
import { notifyHire } from "./notify";
import type { HireCtx, Id, JobRow, Session } from "./types";

/** End an open job and share the held gems. Null when it already ended. */
export async function settleJob(
	jobId: Id,
	end: { by?: Id | string; why: HireEnd },
	ctx: HireCtx
): Promise<JobRow | null> {
	return await withTransaction(
		async (session) => await settleIn(jobId, end, ctx, session),
		{ session: ctx.session }
	);
}

async function settleIn(
	jobId: Id,
	end: { by?: Id | string; why: HireEnd },
	ctx: HireCtx,
	session: Session
): Promise<JobRow | null> {
	const before = await HireJobModel.findOne({ _id: jobId, open: true })
		.session(session)
		.lean<JobRow | null>();
	if (!before) {
		return null;
	}
	const { feeGems, paidGems, refundedGems, workedMinutes } = hireSplit(before);
	const job = await HireJobModel.findOneAndUpdate(
		{ _id: jobId, open: true, workedSeconds: before.workedSeconds },
		{
			$set: {
				busyIds: [],
				dueSeenAt: null,
				endedAt: ctx.now,
				endedBy: end.by ?? null,
				endedWhy: end.why,
				feeGems,
				open: false,
				paidGems,
				refundedGems,
				status: "done",
				waitUntil: null,
				waitWhy: null,
			},
		},
		{ returnDocument: "after", session }
	).lean<JobRow | null>();
	if (!job) {
		return null;
	}
	const paid = await shareGems(job, session);
	if (paid.targetGems !== null) {
		ctx.gems?.(job.targetSteamId, paid.targetGems);
	}
	if (paid.hirerGems !== null) {
		ctx.gems?.(job.hirerSteamId, paid.hirerGems);
	}
	const news = { kind: "ended", minutes: workedMinutes, why: end.why } as const;
	await notifyHire(
		job._id,
		{ other: job.hirerId, recipient: job.targetId },
		{ ...news, as: "target", gems: paidGems },
		session
	);
	await notifyHire(
		job._id,
		{ other: job.targetId, recipient: job.hirerId },
		{ ...news, as: "hirer", debtPaid: paid.debtPaid, gems: refundedGems },
		session
	);
	return job;
}
