// State changes of a player contract shared by create, the staff actions, the
// author's cancel and the lifecycle job. Each is a conditional update on the
// status (and bumps `rev`), so a second or concurrent caller changes nothing.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import type { mongoose } from "@hype/db";
import { ContractModel, PlayerContractModel } from "@hype/db";

import { removeOffers, syncOffers } from "./slots";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;
type Status =
	| "pending"
	| "live"
	| "ended"
	| "cancelled"
	| "rejected"
	| "taken_down";

const DAY_MS = 86_400_000;

/** Publish a pending contract: live until now + its duration, one offer per slot. */
export async function goLive(
	pcId: Id,
	now: Date,
	session: Session
): Promise<boolean> {
	const pc = await PlayerContractModel.findOne(
		{ _id: pcId, status: "pending" },
		{ contractId: 1, durationDays: 1 },
		{ session }
	).lean();
	if (!pc) {
		return false;
	}
	const res = await PlayerContractModel.updateOne(
		{ _id: pcId, status: "pending" },
		{
			$inc: { rev: 1 },
			$set: {
				endsAt: new Date(now.getTime() + pc.durationDays * DAY_MS),
				publishedAt: now,
				status: "live",
			},
		},
		{ session }
	);
	if (res.modifiedCount !== 1) {
		return false;
	}
	await ContractModel.updateOne(
		{ _id: pc.contractId },
		{ $set: { enabled: true } },
		{ session }
	);
	await syncOffers(pcId, now, session);
	return true;
}

/**
 * Move a contract from one of `from` to `to` (it stops being offered): offers
 * removed, the Contract disabled (no new accepts; runs already accepted keep
 * their copy). Returns the document before the change, or null.
 */
export async function closeContract(
	pcId: Id,
	from: readonly Status[],
	to: Status,
	now: Date,
	session: Session,
	review?: { reason: string; reviewerId?: Id | string; reviewerName: string }
) {
	const pc = await PlayerContractModel.findOneAndUpdate(
		{ _id: pcId, status: { $in: [...from] } },
		{
			$inc: { rev: 1 },
			$set: {
				closedAt: now,
				status: to,
				...(review
					? {
							"review.reason": review.reason,
							"review.reviewedAt": now,
							"review.reviewerName": review.reviewerName,
							...(review.reviewerId
								? { "review.reviewerId": review.reviewerId }
								: {}),
						}
					: {}),
			},
		},
		{ returnDocument: "before", session }
	).lean();
	if (!pc) {
		return null;
	}
	await removeOffers(pc.contractId, session);
	await ContractModel.updateOne(
		{ _id: pc.contractId },
		{ $set: { enabled: false } },
		{ session }
	);
	return pc;
}

/**
 * An author publishes straight to live after `trustedApprovedCount`
 * contracts went live and none was taken down in the last
 * `trustedTakedownFreeDays` days.
 */
export async function isTrustedAuthor(
	authorId: Id | string,
	now: Date,
	session?: Session
): Promise<boolean> {
	const opts = session ? { session } : {};
	const [published, takedowns] = await Promise.all([
		PlayerContractModel.countDocuments(
			{ authorId, publishedAt: { $ne: null } },
			opts
		),
		PlayerContractModel.countDocuments(
			{
				authorId,
				closedAt: {
					$gt: new Date(now.getTime() - L.trustedTakedownFreeDays * DAY_MS),
				},
				status: "taken_down",
			},
			opts
		),
	]);
	return published >= L.trustedApprovedCount && takedowns === 0;
}
