// The `game-contracts-overdue` sweep (legacy `Client_SyncJobs`, which only
// ran while the player was online):
// - an UNFINISHED job or class run still open when its grace time ends
//   (deadline + 2 days, `contractClock`) becomes `overdue` and pays the
//   overdue fee (as much as the balance covers);
// - an unfinished side run becomes `expired` at its deadline, at no cost;
//   points made in time that arrive later still count (contract-counters.ts);
// - a FINISHED run (`complete`, not claimed) is never touched: it waits for
//   its claim and never pays a late fee (one of a workshop contract is paid by
//   itself after 30 days, services/player-contracts/auto-claim.ts);
// - an entry fee (#214) comes back when nothing of the run was ever counted.
// Each run is claimed with a conditional update in its own transaction, so a
// concurrent or repeated sweep never charges twice. A run that fails does not
// stop the others: the sweep throws at the end, and the next one tries it again.
import { CONTRACT_GRACE_SECONDS } from "@hype/contracts/contract-time";
import { ContractRunModel, type mongoose, NotificationModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { debit, getBalances, InsufficientFunds } from "@hype/db/lib/wallet";
import {
	contractOverdueFeeCents,
	DEFAULT_CONTRACT_TIME_LIMIT_SECONDS,
} from "@hype/game-contract";

import { Failures } from "../../../lib/failures";
import { releasePlayerSlots } from "../../player-contracts/slots";
import { isUntouched, returnEntryFee } from "./contract-entry-fee";
import {
	type ContractInfo,
	categoryOf,
	contractInfos,
	runClock,
} from "./contract-info";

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
	entryFee?: unknown;
	userId?: Id | null;
}

/**
 * Active runs accepted before `before`, oldest first, `size` at a time. A page
 * can be full of runs with a long time limit that are not due yet, so the
 * sweep reads on until the last one (#6071).
 */
async function* activeRuns(
	category: "side" | { $ne: "side" },
	before: Date,
	size: number
): AsyncGenerator<Candidate[]> {
	let last: { _id: Id; acceptedAt: Date } | undefined;
	do {
		// biome-ignore lint/performance/noAwaitInLoops: each page starts after the one before
		const page: Candidate[] = await ContractRunModel.find(
			{
				acceptedAt: {
					$lt: before,
					...(last && { $gte: last.acceptedAt }),
				},
				category,
				status: "active",
				...(last && {
					$or: [
						{ acceptedAt: { $gt: last.acceptedAt } },
						{ _id: { $gt: last._id }, acceptedAt: last.acceptedAt },
					],
				}),
			},
			{ acceptedAt: 1, category: 1, contractId: 1, entryFee: 1, userId: 1 }
		)
			.sort({ acceptedAt: 1, _id: 1 })
			.limit(size)
			.lean<Candidate[]>();
		if (page.length > 0) {
			yield page;
		}
		const end = page.length < size ? undefined : page.at(-1);
		last = end?.acceptedAt
			? { _id: end._id, acceptedAt: end.acceptedAt }
			: undefined;
	} while (last);
}

async function infosOf(candidates: Candidate[]) {
	return await contractInfos([
		...new Map(
			candidates.map((c) => [String(c.contractId), c.contractId])
		).values(),
	]);
}

/**
 * Close one active run; null when another sweep, a drop or a claim was first.
 * The caller learns from it whether the entry fee goes back.
 */
async function closeRun(
	runId: Id,
	status: "expired" | "overdue",
	session: mongoose.ClientSession
) {
	return await ContractRunModel.findOneAndUpdate(
		{ _id: runId, status: "active" },
		{ $set: { status } },
		{
			projection: { entryFee: 1, lastProgressAt: 1, score: 1, userId: 1 },
			session,
		}
	).lean();
}

const NEVER_STARTED = "The time ran out before you made any progress.";

/** Charge one overdue run (its own transaction); null when another sweep took it. */
async function chargeOverdue(
	run: Candidate & { userId: Id },
	info: Pick<ContractInfo, "id" | "level" | "name" | "player"> | undefined,
	now: Date
): Promise<number | null> {
	return await withTransaction(async (session) => {
		const claimed = await closeRun(run._id, "overdue", session);
		if (!claimed) {
			return null;
		}
		// A player contract frees its slot for the next completer.
		if (info?.player) {
			await releasePlayerSlots(info.id, now, session);
		}
		const balance = (await getBalances(run.userId, session))?.credits ?? 0;
		let fee = Math.min(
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
				fee = 0;
			}
		}
		await ContractRunModel.updateOne(
			{ _id: run._id },
			{ $set: { lateFeeCents: fee } },
			{ session }
		);
		const contract = `your contract '${info?.name ?? ""}'`;
		await NotificationModel.create(
			[
				{
					category: "system",
					createdAt: now,
					message:
						fee > 0
							? `You have been charged $${(fee / 100).toFixed(2)} for failing to complete ${contract} 2 days after it was due.`
							: `You did not complete ${contract} within 2 days after it was due. Nothing was charged.`,
					payload: { href: "/contracts", runId: String(run._id) },
					recipientId: run.userId,
					title: "Contract overdue",
					type: "contracts.overdue",
				},
			],
			{ session }
		);
		// After the late fee, so the returned money cannot raise that fee.
		if (isUntouched(claimed)) {
			await returnEntryFee(claimed, NEVER_STARTED, now, session);
		}
		return fee;
	});
}

/** Unfinished job / class runs past their grace time: overdue + fee. */
async function sweepLate(
	candidates: Candidate[],
	now: Date,
	result: OverdueResult,
	failures: Failures
) {
	const infos = await infosOf(candidates);
	for (const run of candidates) {
		const info = infos.get(String(run.contractId));
		const category = categoryOf(run.category);
		const { userId } = run;
		if (!(userId && run.acceptedAt)) {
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
		const charged = await failures.run(
			{ action: "contracts.overdue_failed", runId: String(run._id) },
			() => chargeOverdue({ ...run, userId }, info, now)
		);
		if (typeof charged === "number") {
			result.marked += 1;
			if (charged > 0) {
				result.charged += 1;
				result.chargedCents += charged;
			}
		}
	}
}

/** Expire one side run that cost an entry fee; false when it was closed already. */
async function expirePaidSide(runId: Id, now: Date): Promise<boolean> {
	return await withTransaction(async (session) => {
		const run = await closeRun(runId, "expired", session);
		if (run && isUntouched(run)) {
			await returnEntryFee(run, NEVER_STARTED, now, session);
		}
		return run !== null;
	});
}

/** Unfinished side runs past their deadline: expired, nothing charged. */
async function sweepSide(
	candidates: Candidate[],
	now: Date,
	result: OverdueResult,
	failures: Failures
) {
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
	const free = due.filter((run) => !run.entryFee);
	if (free.length > 0) {
		const res = await ContractRunModel.updateMany(
			{ _id: { $in: free.map((r) => r._id) }, status: "active" },
			{ $set: { status: "expired" } }
		);
		result.expired += res.modifiedCount;
	}
	for (const run of due.filter((r) => r.entryFee)) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction per run
		const done = await failures.run(
			{ action: "contracts.expire_failed", runId: String(run._id) },
			() => expirePaidSide(run._id, now)
		);
		result.expired += done ? 1 : 0;
	}
}

export async function sweepOverdueContracts(
	now = new Date(),
	pageSize = 500
): Promise<OverdueResult> {
	const result: OverdueResult = {
		charged: 0,
		chargedCents: 0,
		expired: 0,
		marked: 0,
	};
	const failures = new Failures();
	for await (const page of activeRuns("side", now, pageSize)) {
		await sweepSide(page, now, result, failures);
	}
	const lateBefore = new Date(now.getTime() - CONTRACT_GRACE_SECONDS * 1000);
	for await (const page of activeRuns({ $ne: "side" }, lateBefore, pageSize)) {
		await sweepLate(page, now, result, failures);
	}
	failures.throwIfAny("contracts that ran out could not be closed");
	return result;
}
