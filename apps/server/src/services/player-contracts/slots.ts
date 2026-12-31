// Slots of a player contract. While it is live there is one ContractOffer per
// free slot, expiring with the contract (the staff restock never touches
// them). free = slots - paid completions - payable runs - live offers.
//
// A run is "payable" while it can still earn the reward: active and inside its
// time limit (plus a short grace for game events that arrive late), or
// completed in time and not turned in yet (it is paid by itself after 30 days,
// ./auto-claim.ts). A run past its time limit gives its slot back, as do
// abandoned and overdue runs.
//
// Every slot change first bumps `PlayerContract.rev`, so two transactions that
// recount the same contract conflict and run one after the other.
import {
	ContractOfferModel,
	ContractRunModel,
	type mongoose,
	PlayerContractModel,
} from "@hype/db";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

/** Late game events (plugin outbox) may still complete a run this long after its limit. */
export const RUN_EVENT_GRACE_MS = 60 * 60 * 1000;

const HOUR_MS = 3_600_000;

/** Mongo filter of the payable runs of a contract. */
export function payableRunsFilter(
	contractId: Id,
	runLimitHours: number,
	now: Date
) {
	const limitMs = runLimitHours * HOUR_MS;
	return {
		$or: [
			{
				acceptedAt: {
					$gt: new Date(now.getTime() - limitMs - RUN_EVENT_GRACE_MS),
				},
				status: "active" as const,
			},
			{
				$expr: {
					$lte: ["$completedAt", { $add: ["$acceptedAt", limitMs] }],
				},
				status: "complete" as const,
			},
		],
		contractId,
	};
}

/** Did a run complete inside its time limit (the condition of a payout)? */
export function completedInTime(
	run: { acceptedAt?: Date | null; completedAt?: Date | null },
	runLimitHours: number
): boolean {
	if (!(run.acceptedAt && run.completedAt)) {
		return false;
	}
	return (
		run.completedAt.getTime() <=
		run.acceptedAt.getTime() + runLimitHours * HOUR_MS
	);
}

export async function countPayableRuns(
	contractId: Id,
	runLimitHours: number,
	now: Date,
	session: Session
): Promise<number> {
	return await ContractRunModel.countDocuments(
		payableRunsFilter(contractId, runLimitHours, now),
		{ session }
	);
}

/**
 * Bring the live offers of a live player contract to its free slots
 * (creates the missing ones). Returns the number of offers created.
 */
export async function syncOffers(
	playerContractId: Id,
	now: Date,
	session: Session
): Promise<number> {
	const pc = await PlayerContractModel.findOneAndUpdate(
		{ _id: playerContractId, endsAt: { $gt: now }, status: "live" },
		{ $inc: { rev: 1 } },
		{ returnDocument: "after", session }
	).lean();
	if (!pc?.endsAt) {
		return 0;
	}
	const [payable, offers] = await Promise.all([
		countPayableRuns(pc.contractId, pc.runLimitHours, now, session),
		ContractOfferModel.countDocuments(
			{ contractId: pc.contractId, expiresAt: { $gt: now } },
			{ session }
		),
	]);
	const free = pc.slots - pc.completions - payable - offers;
	if (free <= 0) {
		return 0;
	}
	await ContractOfferModel.insertMany(
		Array.from({ length: free }, () => ({
			contractId: pc.contractId,
			expiresAt: pc.endsAt,
			stockedAt: now,
		})),
		{ session }
	);
	return free;
}

/** A run of the contract behind `contractId` left (abandon, overdue): offer its slot again. */
export async function releasePlayerSlots(
	contractId: Id,
	now: Date,
	session: Session
): Promise<number> {
	const pc = await PlayerContractModel.findOne(
		{ contractId },
		{ _id: 1 },
		{ session }
	).lean();
	return pc ? await syncOffers(pc._id, now, session) : 0;
}

/** Remove every offer of a contract (it left `live`). */
export async function removeOffers(
	contractId: Id,
	session: Session
): Promise<number> {
	const res = await ContractOfferModel.deleteMany({ contractId }, { session });
	return res.deletedCount;
}
