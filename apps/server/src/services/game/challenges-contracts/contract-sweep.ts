// The `game-contracts-overdue` sweep (legacy `Client_SyncJobs`, which only
// ran while the player was online):
// - an UNFINISHED job or class run still open when its grace time ends
//   (deadline + 2 days, `contractClock`) becomes `overdue` and pays the
//   overdue fee (as much as the balance covers);
// - an unfinished side run becomes `expired` at its deadline, at no cost;
// - a FINISHED run (`complete`, not claimed) is never touched: it waits for
//   its claim and never pays a late fee.
// Each run is claimed with a conditional update in its own transaction, so a
// concurrent or repeated sweep never charges twice.
import { CONTRACT_GRACE_SECONDS } from "@hype/contracts/contract-time";
import type { mongoose } from "@hype/db";
import { ContractRunModel, NotificationModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { debit, getBalances, InsufficientFunds } from "@hype/db/lib/wallet";
import {
	contractOverdueFeeCents,
	DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
} from "@hype/game-contract";

import { releasePlayerSlots } from "../../player-contracts/slots";
import type { ContractInfo } from "./contract-info";
import { categoryOf, contractInfos, runClock } from "./contract-info";

type Id = mongoose.Types.ObjectId;

export interface OverdueResult {
	charged: number;
	chargedCents: number;
	/** Side runs whose timer ran out (no cost). */
	expired: number;
	marked: number;
}

interface Candidate {
	_id: Id;
	acceptedAt?: Date | null;
	category?: string | null;
	contractId: Id;
	userId?: Id | null;
}

async function infosOf(candidates: Candidate[]) {
	return await contractInfos([
		...new Map(
			candidates.map((c) => [String(c.contractId), c.contractId])
		).values(),
	]);
}

/** Charge one overdue run (its own transaction); null when another sweep took it. */
async function chargeOverdue(
	run: Candidate & { userId: Id },
	info: Pick<ContractInfo, "id" | "level" | "name" | "player"> | undefined,
	now: Date
): Promise<number | null> {
	return await withTransaction(async (session) => {
		const claimed = await ContractRunModel.updateOne(
			{ _id: run._id, status: "active" },
			{ $set: { status: "overdue" } },
			{ session }
		);
		if (claimed.modifiedCount !== 1) {
			return null;
		}
		// A player contract frees its slot for the next completer.
		if (info?.player) {
			await releasePlayerSlots(info.id, now, session);
		}
		const balance = (await getBalances(run.userId, session))?.credits ?? 0;
		const fee = Math.min(
			contractOverdueFeeCents(info?.level ?? 1),
			Math.max(0, balance)
		);
		if (fee > 0) {
			try {
				await debit(run.userId, "credits", fee, {
					meta: { runId: String(run._id) },
					reason: "game:contracts.overdue",
					ref: { id: run._id, type: "ContractRun" },
					session,
				});
			} catch (error) {
				if (!(error instanceof InsufficientFunds)) {
					throw error;
				}
			}
		}
		await NotificationModel.create(
			[
				{
					category: "system",
					createdAt: now,
					message: `You have been charged $${(fee / 100).toFixed(2)} for failing to complete your contract '${info?.name ?? ""}' 2 days after it was due.`,
					payload: { href: "/contracts", runId: String(run._id) },
					recipientId: run.userId,
					title: "Contract overdue",
					type: "contracts.overdue",
				},
			],
			{ session }
		);
		return fee;
	});
}

/** Unfinished job / class runs past their grace time: overdue + fee. */
async function sweepLate(now: Date, limit: number, result: OverdueResult) {
	const candidates = await ContractRunModel.find(
		{
			acceptedAt: {
				$lt: new Date(now.getTime() - CONTRACT_GRACE_SECONDS * 1000),
			},
			status: "active",
		},
		{ acceptedAt: 1, category: 1, contractId: 1, userId: 1 }
	)
		.sort({ acceptedAt: 1, _id: 1 })
		.limit(limit)
		.lean<Candidate[]>();
	const infos = await infosOf(candidates);
	for (const run of candidates) {
		const info = infos.get(String(run.contractId));
		const category = categoryOf(run.category);
		if (!(run.userId && run.acceptedAt) || category === "side") {
			continue;
		}
		const { graceEndsAt } = runClock(run.acceptedAt, {
			category,
			timeLimit: info?.timeLimit ?? DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
		});
		if (!graceEndsAt || now.getTime() <= graceEndsAt.getTime()) {
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per run
		const charged = await chargeOverdue(
			{ ...run, userId: run.userId },
			info,
			now
		);
		if (charged !== null) {
			result.marked += 1;
			if (charged > 0) {
				result.charged += 1;
				result.chargedCents += charged;
			}
		}
	}
}

/** Unfinished side runs past their deadline: expired, nothing charged. */
async function sweepSide(now: Date, limit: number, result: OverdueResult) {
	const candidates = await ContractRunModel.find(
		{ acceptedAt: { $lt: now }, category: "side", status: "active" },
		{ acceptedAt: 1, contractId: 1 }
	)
		.sort({ acceptedAt: 1, _id: 1 })
		.limit(limit)
		.lean<Candidate[]>();
	const infos = await infosOf(candidates);
	const due = candidates.filter((run) => {
		const timeLimit =
			infos.get(String(run.contractId))?.timeLimit ??
			DEFAULT_CONTRACT_TIME_LIMIT_SECONDS;
		return (
			run.acceptedAt &&
			now.getTime() >
				runClock(run.acceptedAt, {
					category: "side",
					timeLimit,
				}).deadline.getTime()
		);
	});
	if (due.length === 0) {
		return;
	}
	const res = await ContractRunModel.updateMany(
		{ _id: { $in: due.map((r) => r._id) }, status: "active" },
		{ $set: { status: "expired" } }
	);
	result.expired += res.modifiedCount;
}

export async function sweepOverdueContracts(
	now = new Date(),
	limit = 500
): Promise<OverdueResult> {
	const result: OverdueResult = {
		charged: 0,
		chargedCents: 0,
		expired: 0,
		marked: 0,
	};
	await sweepSide(now, limit, result);
	await sweepLate(now, limit, result);
	return result;
}
