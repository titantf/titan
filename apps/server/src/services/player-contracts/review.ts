// Staff review (approve, reject, take down) and the author's cancel. Every
// action is one transaction: a conditional status flip first, then the
// refund it causes (settleContract, exactly once: credits and the author's
// held reward items), the staff log entry
// (logStaffAction) and the author's notification.
//   approve   pending -> live, never by its own author (#2184)
//   reject    pending -> rejected, full refund (pool and fee)
//   takedown  live or ended (not settled) -> taken_down: open runs closed
//             without the abandon fee, unpaid escrow refunded, fee kept
//   cancel    author, pending or live, no run that can still be paid: unpaid
//             escrow refunded, fee kept
import type { PlayerContractActionResult } from "@hype/contracts/player-contracts";
import { ContractRunModel, mongoose, PlayerContractModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logStaffAction, type StaffActor } from "../admin/logs";
import { type PlayerContractDoc, toSummaries } from "./dto";
import {
	contractNotFound,
	contractWrongState,
	PLAYER_CONTRACT_ERRORS as E,
	PlayerContractError,
} from "./errors";
import { type Settled, settleContract } from "./money";
import { givenText, notifyPlayerContract } from "./notify";
import { countPayableRuns } from "./slots";
import { closeContract, goLive } from "./state";

type Id = mongoose.Types.ObjectId;

const OPEN_RUNS = ["active", "complete"] as const;

const oid = (id: StaffActor["id"]) => new mongoose.Types.ObjectId(String(id));

async function result(
	id: Id,
	settled: Settled,
	now: Date
): Promise<PlayerContractActionResult> {
	const pc = await PlayerContractModel.findById(id).lean<PlayerContractDoc>();
	if (!pc) {
		throw contractNotFound();
	}
	const [contract] = await toSummaries([pc], now);
	return {
		contract: contract as NonNullable<typeof contract>,
		refundedCents: settled.cents,
		returnedItems: settled.items,
	};
}

async function requireContract(id: string) {
	const pc = await PlayerContractModel.findById(id, {
		authorId: 1,
		name: 1,
		status: 1,
	}).lean();
	if (!pc) {
		throw contractNotFound();
	}
	return pc;
}

const label = (pc: { _id: Id; name: string }) =>
	`player contract "${pc.name}" (${String(pc._id)})`;

export async function approveContract(
	id: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<PlayerContractActionResult> {
	const pc = await requireContract(id);
	if (String(pc.authorId) === String(actor.id)) {
		throw new PlayerContractError(
			E.ownContract.status,
			E.ownContract.code,
			"This is your own contract. Another staff member has to approve it."
		);
	}
	await withTransaction(async (session) => {
		if (!(await goLive(pc._id, now, session))) {
			throw contractWrongState(
				"Only a contract waiting for review can be approved."
			);
		}
		await PlayerContractModel.updateOne(
			{ _id: pc._id },
			{
				$set: {
					"review.reason": reason,
					"review.reviewedAt": now,
					"review.reviewerId": oid(actor.id),
					"review.reviewerName": actor.name,
				},
			},
			{ session }
		);
		await logStaffAction(actor, `approved ${label(pc)} (${reason})`, {
			session,
		});
		await notifyPlayerContract(pc.authorId, pc, { kind: "approved" }, session);
	});
	return await result(pc._id, { cents: 0, items: 0 }, now);
}

export async function rejectContract(
	id: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<PlayerContractActionResult> {
	const pc = await requireContract(id);
	const refunded = await withTransaction(async (session) => {
		const before = await closeContract(
			pc._id,
			["pending"],
			"rejected",
			now,
			session,
			{
				reason,
				reviewerId: oid(actor.id),
				reviewerName: actor.name,
			}
		);
		if (!before) {
			throw contractWrongState(
				"Only a contract waiting for review can be rejected."
			);
		}
		const settled = await settleContract(
			pc._id,
			now,
			{ refundFee: true },
			session
		);
		await logStaffAction(
			actor,
			`rejected ${label(pc)}, refunded ${givenText(settled.cents, settled.items)} (${reason})`,
			{ session }
		);
		await notifyPlayerContract(
			pc.authorId,
			pc,
			{
				kind: "rejected",
				reason,
				refundCents: settled.cents,
				refundItems: settled.items,
			},
			session
		);
		return settled;
	});
	return await result(pc._id, refunded, now);
}

export async function takeDownContract(
	id: string,
	actor: StaffActor,
	reason: string,
	now = new Date()
): Promise<PlayerContractActionResult> {
	const pc = await requireContract(id);
	const refunded = await withTransaction(async (session) => {
		const before = await PlayerContractModel.findOne(
			{ _id: pc._id, settledAt: null, status: { $in: ["live", "ended"] } },
			{ status: 1 },
			{ session }
		).lean();
		const closed = before
			? await closeContract(
					pc._id,
					["live", "ended"],
					"taken_down",
					now,
					session,
					{
						reason,
						reviewerId: oid(actor.id),
						reviewerName: actor.name,
					}
				)
			: null;
		if (!closed) {
			throw contractWrongState(
				"Only a live or unsettled contract can be taken down."
			);
		}
		const runs = await ContractRunModel.find(
			{ contractId: closed.contractId, status: { $in: [...OPEN_RUNS] } },
			{ userId: 1 },
			{ session }
		).lean();
		// Closed without the abandon fee: the players did nothing wrong.
		await ContractRunModel.updateMany(
			{ _id: { $in: runs.map((r) => r._id) }, status: { $in: [...OPEN_RUNS] } },
			{ $set: { status: "abandoned" } },
			{ session }
		);
		const settled = await settleContract(
			pc._id,
			now,
			{ refundFee: false },
			session
		);
		await logStaffAction(
			actor,
			`took down ${label(pc)}, closed ${runs.length} runs, refunded ${givenText(settled.cents, settled.items)} (${reason})`,
			{ session }
		);
		await notifyPlayerContract(
			pc.authorId,
			pc,
			{
				kind: "takenDown",
				reason,
				refundCents: settled.cents,
				refundItems: settled.items,
			},
			session
		);
		for (const run of runs) {
			if (run.userId) {
				// biome-ignore lint/performance/noAwaitInLoops: at most 25 runs, one transaction
				await notifyPlayerContract(
					run.userId,
					pc,
					{ kind: "runClosed" },
					session
				);
			}
		}
		return settled;
	});
	return await result(pc._id, refunded, now);
}

export async function cancelContract(
	id: string,
	userId: string,
	now = new Date()
): Promise<PlayerContractActionResult> {
	const pc = await requireContract(id);
	if (String(pc.authorId) !== userId) {
		throw new PlayerContractError(
			403,
			"PLAYER_CONTRACT_NOT_AUTHOR",
			"Only the author can cancel this contract."
		);
	}
	const refunded = await withTransaction(async (session) => {
		// The flip writes the document an accept also writes: they never overlap.
		const before = await closeContract(
			pc._id,
			["pending", "live"],
			"cancelled",
			now,
			session
		);
		if (!before) {
			throw contractWrongState(
				"Only a pending or live contract can be cancelled."
			);
		}
		// A run past its time limit pays nothing and gave its slot back (#5975).
		const held = await countPayableRuns(
			before.contractId,
			before.runLimitHours,
			now,
			session
		);
		if (held > 0) {
			throw new PlayerContractError(
				409,
				"PLAYER_CONTRACT_RUNS_ACTIVE",
				"A player is working on this contract. You can cancel it once nobody holds a run."
			);
		}
		return await settleContract(pc._id, now, { refundFee: false }, session);
	});
	return await result(pc._id, refunded, now);
}
