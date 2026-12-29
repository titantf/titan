// Finished runs nobody turns in. A run that was completed in time holds its
// slot, and the author's money, until its player claims it. 30 days
// (`autoClaimDays`) after it was finished the lifecycle job (./lifecycle.ts)
// claims it for the player:
// - it is paid through `applyTurnIn`, the code of a claim on the website, in
//   one transaction: the run flips `complete` -> `rewarded` once, so a second
//   sweep, the player's own claim or a takedown at the same moment finds
//   nothing left to pay, and a sweep that is cut off has written nothing;
// - a player who cannot be paid (a site or trade ban without an end, or the
//   account is gone) gets nothing: the run is closed, and the settle step that
//   follows gives the slot back to the author with the usual refund;
// - what only refuses a claim for now (a ban that ends, a limit on payouts)
//   leaves the run finished. A later sweep tries it again.
//
// It starts from the player contracts, so a run of any other contract (staff,
// season, campaign, team) is never read.
import { isDomainError } from "@hype/contracts/errors";
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import { TRADE_BANNED_CODE } from "@hype/contracts/trade-bans";
import {
	ContractModel,
	ContractRunModel,
	type mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { type BanParty, bannedAmong } from "../core/bans";
import { tradeBannedAmong } from "../core/trade-bans";
import { applyTurnIn } from "../game/challenges-contracts/contracts";
import { siteCtxIn } from "../game/core/site-ctx";
import { recentPayouts } from "./game";
import { notifyPlayerContract } from "./notify";
import { completedInTime } from "./slots";

type Id = mongoose.Types.ObjectId;
type Session = mongoose.ClientSession;

const DAY_MS = 86_400_000;
/** A ban still in force this long from now counts as one without an end. */
const NO_END_MS = 365 * DAY_MS;
/** Runs one sweep pays or closes: the first one finds every old run at once. */
const PER_SWEEP = 50;
/** Runs one sweep reads: more, so some that wait do not hold up the others. */
const READ = 200;

/**
 * Refusals that pass: the trade ban ends, the daily count starts again, or the
 * player (or a takedown) was a moment earlier.
 */
const WAITS = new Set<string>([
	"NOT_COMPLETE",
	"P2P_PAIR_LIMIT",
	TRADE_BANNED_CODE,
]);

interface Job {
	_id: Id;
	authorId: Id;
	contractId: Id;
	name: string;
	runLimitHours: number;
}

interface Run {
	_id: Id;
	userId?: Id | null;
}

/** Mongo filter of the runs that waited long enough. */
interface DueRuns {
	completedAt: { $lte: Date };
	contractId: { $in: Id[] };
	status: "complete";
}

/** Which players have a ban, and which of those bans never end (`NO_END_MS`). */
async function bansOf(parties: BanParty[], now: Date, session?: Session) {
	const later = new Date(now.getTime() + NO_END_MS);
	const siteNow = await bannedAmong(parties, now, session);
	const tradeNow = await tradeBannedAmong(parties, now, session);
	const siteLater = await bannedAmong(parties, later, session);
	const tradeLater = await tradeBannedAmong(parties, later, session);
	return parties.map((_, i) => ({
		banned: Boolean(siteNow[i] || tradeNow[i]),
		forGood: Boolean(siteLater[i] || tradeLater[i]),
	}));
}

type Outcome = "autoPaid" | "returned" | "waits";

export interface UnclaimedResult {
	autoPaid: number;
	failed: number;
	returned: number;
}

/** Close a run that cannot be paid. The settle step refunds its slot. */
async function giveBack(
	run: Run,
	job: Job,
	hasAccount: boolean,
	session: Session
): Promise<Outcome> {
	const closed = await ContractRunModel.updateOne(
		{ _id: run._id, status: "complete" },
		{ $set: { status: "abandoned" } },
		{ session }
	);
	if (closed.modifiedCount !== 1) {
		return "waits";
	}
	if (run.userId && hasAccount) {
		await notifyPlayerContract(
			run.userId,
			job,
			{ kind: "autoClosed" },
			session
		);
	}
	return "returned";
}

/** Claim one run for its player, or give its slot back. */
const claimFor = (run: Run, job: Job, now: Date): Promise<Outcome> =>
	withTransaction(async (session) => {
		const { userId } = run;
		const ctx = userId
			? await siteCtxIn(
					{
						ledgerRef: { id: run._id, type: "ContractRun" },
						now,
						type: "site.contracts.turnIn",
						userId,
					},
					session
				)
			: null;
		if (!(userId && ctx)) {
			return await giveBack(run, job, false, session);
		}
		const [ban] = await bansOf(
			[{ steamId: ctx.steamId, userId }],
			now,
			session
		);
		if (ban?.forGood) {
			return await giveBack(run, job, true, session);
		}
		if (ban?.banned) {
			return "waits";
		}
		// Over this limit a claim closes the run for nothing: wait for room.
		const recent = await recentPayouts(job.authorId, userId, now, session);
		if (recent >= L.payoutsPerCompleterPerAuthor) {
			return "waits";
		}
		// Without this row `applyTurnIn` would take it for a staff contract.
		const isJob = await ContractModel.exists({
			_id: job.contractId,
			kind: "player",
		}).session(session);
		if (!isJob) {
			throw new Error(`contract ${String(job.contractId)} missing`);
		}
		const { rewards } = await applyTurnIn(ctx, { runId: String(run._id) });
		const payout = await PlayerContractPayoutModel.findOne(
			{ runId: run._id },
			{ cents: 1 },
			{ session }
		).lean();
		if (!payout) {
			// Turned in, but nothing was left to pay it from.
			await notifyPlayerContract(userId, job, { kind: "autoClosed" }, session);
			return "returned";
		}
		await notifyPlayerContract(
			userId,
			job,
			{
				cents: payout.cents,
				// The credits come first in the list, when there are any.
				items: rewards.slice(payout.cents > 0 ? 1 : 0).map((r) => r.label),
				kind: "autoPaid",
			},
			session
		);
		return "autoPaid";
	});

/**
 * Players of these runs who only have to wait: their ban ends. They are left out
 * of the read, so they never take the place of others in it.
 */
async function waitingPlayers(due: DueRuns, now: Date): Promise<Id[]> {
	const userIds = await ContractRunModel.distinct("userId", due);
	const players = await ProfileModel.find(
		{ userId: { $in: userIds.filter((id): id is Id => Boolean(id)) } },
		{ steamId: 1, userId: 1 }
	).lean<{ steamId?: string | null; userId: Id }[]>();
	const bans = await bansOf(players, now);
	return players
		.filter((_, i) => bans[i]?.banned && !bans[i]?.forGood)
		.map((p) => p.userId);
}

/** One run, in its own transaction: a run that fails does not stop the others. */
async function settleRun(
	run: Run,
	job: Job,
	now: Date
): Promise<Outcome | "failed"> {
	try {
		return await claimFor(run, job, now);
	} catch (error) {
		if (isDomainError(error) && WAITS.has(error.code)) {
			return "waits";
		}
		logEvent(
			"error",
			{
				action: "player_contracts.auto_claim",
				playerContractId: String(job._id),
				runId: String(run._id),
			},
			error
		);
		return "failed";
	}
}

/**
 * Pay the finished runs of ended contracts that waited `autoClaimDays`, oldest
 * first, at most `limit` a sweep. A live contract cannot have one: it ends
 * within `durationMaxDays`.
 */
export async function payUnclaimedRuns(
	now: Date,
	limit = PER_SWEEP
): Promise<UnclaimedResult> {
	const done = { autoPaid: 0, failed: 0, returned: 0, waits: 0 };
	const jobs = await PlayerContractModel.find(
		{ settledAt: null, status: "ended" },
		{ authorId: 1, contractId: 1, name: 1, runLimitHours: 1 }
	).lean<Job[]>();
	const jobOf = new Map(jobs.map((job) => [String(job.contractId), job]));
	const due: DueRuns = {
		completedAt: { $lte: new Date(now.getTime() - L.autoClaimDays * DAY_MS) },
		contractId: { $in: jobs.map((job) => job.contractId) },
		status: "complete",
	};
	const runs =
		jobs.length > 0
			? await ContractRunModel.find(
					{ ...due, userId: { $nin: await waitingPlayers(due, now) } },
					{ acceptedAt: 1, completedAt: 1, contractId: 1, userId: 1 }
				)
					.sort({ completedAt: 1, _id: 1 })
					.limit(READ)
					.lean()
			: [];
	for (const run of runs) {
		if (done.autoPaid + done.returned >= limit) {
			break;
		}
		const job = jobOf.get(String(run.contractId));
		// A run finished after its time limit is not paid and holds no slot.
		if (job && completedInTime(run, job.runLimitHours)) {
			// biome-ignore lint/performance/noAwaitInLoops: one transaction per run
			const outcome = await settleRun(run, job, now);
			done[outcome] += 1;
		}
	}
	return {
		autoPaid: done.autoPaid,
		failed: done.failed,
		returned: done.returned,
	};
}
