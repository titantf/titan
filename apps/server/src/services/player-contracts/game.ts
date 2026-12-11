// Player contracts in the game event pipeline (called from
// game/challenges-contracts/contracts.ts inside the event transaction):
// - accept: completer gates, never the author, one run per player per job,
//   at most 3 payouts from one author per completer per rolling 7 days;
// - turn-in: pay the per-completion reward from the author's escrow (never
//   through the reward kernel, which mints), once per run and per player,
//   counted against the server's p2p budget and the p2p pair meter.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import type { mongoose } from "@hype/db";
import {
	ContractRunModel,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { RewardView } from "@hype/game-contract";

import { meterP2pPair } from "../game/casino/common";
import type { ContractInfo } from "../game/challenges-contracts/contract-info";
import type { EventCtx } from "../game/core/registry";
import { completerReasons, standingOf } from "./gates";
import { payFromEscrow } from "./money";
import { notifyPlayerContract } from "./notify";
import { creditsRewardView } from "./rewards";
import { completedInTime, syncOffers } from "./slots";

type Id = mongoose.Types.ObjectId;

const DAY_MS = 86_400_000;

/** Payouts from `authorId` to `completerId` inside the rolling window ending at `now`. */
export async function recentPayouts(
	authorId: Id,
	completerId: Id,
	now: Date,
	session?: mongoose.ClientSession
): Promise<number> {
	return await PlayerContractPayoutModel.countDocuments(
		{
			authorId,
			completerId,
			paidAt: { $gt: new Date(now.getTime() - L.payoutWindowDays * DAY_MS) },
		},
		session ? { session } : {}
	);
}

/**
 * Why a player may not take this job (empty: allowed). Shared by the accept
 * event and the web detail page, so both say the same thing.
 */
export async function takeBlockers(
	pc: { _id: Id; authorId: Id; authorSteamId: string; contractId: Id },
	player: { steamId: string; userId: Id },
	now: Date,
	session?: mongoose.ClientSession
): Promise<{ code: string; reasons: string[] }> {
	if (
		String(pc.authorId) === String(player.userId) ||
		pc.authorSteamId === player.steamId
	) {
		return { code: "OWN_CONTRACT", reasons: ["You cannot take your own job."] };
	}
	const standing = await standingOf(player.userId, now, session);
	const gates = standing ? completerReasons(standing) : ["Profile not found."];
	if (gates.length > 0) {
		return { code: "NOT_ELIGIBLE", reasons: gates };
	}
	if (
		await ContractRunModel.exists({
			contractId: pc.contractId,
			userId: player.userId,
		}).session(session ?? null)
	) {
		return {
			code: "ALREADY_TAKEN",
			reasons: ["You already took this job. Each player gets one run."],
		};
	}
	const paid = await recentPayouts(pc.authorId, player.userId, now, session);
	if (paid >= L.payoutsPerCompleterPerAuthor) {
		return {
			code: "AUTHOR_PAYOUT_LIMIT",
			reasons: [
				`You were paid for ${L.payoutsPerCompleterPerAuthor} jobs by this author in the last ${L.payoutWindowDays} days.`,
			],
		};
	}
	return { code: "", reasons: [] };
}

/** `contracts.accept` of a player contract: gates, then hold the job (rev bump). */
export async function acceptPlayerContract(
	ctx: EventCtx,
	contractId: Id
): Promise<void> {
	// Server time, not the game server's event time: the gates and the payout
	// window never depend on a clock the game server reports.
	const now = ctx.receivedAt;
	// Written first: a concurrent cancel or takedown of this job conflicts here.
	const pc = await PlayerContractModel.findOneAndUpdate(
		{ contractId, endsAt: { $gt: now }, status: "live" },
		{ $inc: { rev: 1 } },
		{
			projection: { authorId: 1, authorSteamId: 1, contractId: 1 },
			session: ctx.session,
		}
	).lean();
	if (!pc) {
		ctx.reject(
			"CONTRACT_DISABLED",
			"This contract is not available right now."
		);
	}
	const blocked = await takeBlockers(
		pc,
		{ steamId: ctx.steamId as string, userId: ctx.userId as Id },
		now,
		ctx.session
	);
	if (blocked.code) {
		ctx.reject(blocked.code, blocked.reasons[0]);
	}
}

interface TurnInRun {
	_id: Id;
	acceptedAt?: Date | null;
	completedAt?: Date | null;
	contractId: Id;
	userId: Id;
}

/** Nothing is paid: the run is closed and its slot offered again. */
async function unpaid(ctx: EventCtx, pcId: Id, reason: string) {
	await syncOffers(pcId, ctx.receivedAt, ctx.session);
	ctx.audit({ playerContractUnpaid: reason });
	return { rewards: [] as RewardView[], skipped: [reason] };
}

/** `contracts.turnIn` of a player contract (the run is already flipped to rewarded). */
export async function payPlayerTurnIn(
	ctx: EventCtx,
	run: TurnInRun,
	info: Pick<ContractInfo, "id" | "name">
): Promise<{ rewards: RewardView[]; skipped: string[] }> {
	const pc = await PlayerContractModel.findOne({ contractId: info.id }, null, {
		session: ctx.session,
	}).lean();
	if (!pc) {
		throw new Error(`player contract of ${String(info.id)} missing`);
	}
	if (!completedInTime(run, pc.runLimitHours)) {
		return await unpaid(
			ctx,
			pc._id,
			"Finished after the time limit: not paid."
		);
	}
	const recent = await recentPayouts(
		pc.authorId,
		run.userId,
		ctx.receivedAt,
		ctx.session
	);
	if (recent >= L.payoutsPerCompleterPerAuthor) {
		return await unpaid(ctx, pc._id, "Author payout limit reached: not paid.");
	}
	const steamId = ctx.steamId as string;
	const balance = await payFromEscrow(
		pc._id,
		run.userId,
		pc.rewardCents,
		{ eventId: ctx.eventId, runId: String(run._id) },
		ctx.session
	);
	if (balance === null) {
		// Escrow already settled (a run completed in time but reported very late).
		return await unpaid(ctx, pc._id, "This job has no escrow left: not paid.");
	}
	try {
		// Unique per run and per (job, player): a second payout aborts the transaction.
		await PlayerContractPayoutModel.create(
			[
				{
					authorId: pc.authorId,
					cents: pc.rewardCents,
					completerId: run.userId,
					completerSteamId: steamId,
					paidAt: ctx.receivedAt,
					playerContractId: pc._id,
					runId: run._id,
				},
			],
			{ session: ctx.session }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return ctx.reject("ALREADY_PAID", "You were already paid for this job.");
		}
		throw error;
	}
	ctx.budget("p2pTransfersCents", pc.rewardCents);
	await meterP2pPair(ctx, pc.authorSteamId, steamId);
	ctx.hot(steamId, "wallet.credits", balance);
	const completer = await ProfileModel.findOne(
		{ userId: run.userId },
		{ name: 1 },
		{ session: ctx.session }
	).lean();
	await notifyPlayerContract(
		pc.authorId,
		pc,
		{
			cents: pc.rewardCents,
			completer: completer?.name || "A player",
			kind: "completed",
		},
		ctx.session
	);
	ctx.audit({ playerContractPaidCents: pc.rewardCents });
	return {
		rewards: [await creditsRewardView(pc.rewardCents, ctx.session)],
		skipped: [],
	};
}
