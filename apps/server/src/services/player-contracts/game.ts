// Player contracts in the game event pipeline (called from
// game/challenges-contracts/contracts.ts inside the event transaction):
// - accept: completer gates, never the author, one run per player per job,
//   at most 3 payouts from one author per completer per rolling 7 days (the
//   runs the player holds count, so none of them ends without its payout);
// - turn-in: pay the per-completion reward from the author's escrow (never
//   through the reward kernel, which mints), once per run and per player,
//   plus the credits of the bonus steps the run finished (#1795), counted
//   against the server's p2p budget and the p2p pair meter, and hand over the
//   reward items (./items.ts) in the same transaction.
import { PLAYER_CONTRACT_LIMITS as L } from "@hype/contracts/player-contracts";
import {
	ContractRunModel,
	ContractTaskModel,
	type mongoose,
	PlayerContractModel,
	PlayerContractPayoutModel,
	ProfileModel,
} from "@hype/db";
import { isDuplicateKeyError } from "@hype/db/lib/errors";
import type { RewardView } from "@hype/game-contract";

import { logEvent } from "../../lib/request-log";
import { meterP2pPair, requireMayTrade } from "../game/casino/common";
import type { ContractInfo } from "../game/challenges-contracts/contract-info";
import { earnedBonusCents } from "../game/challenges-contracts/steps";
import type { EventCtx } from "../game/core/registry";
import { transferBlocked } from "../market/transfer-guard";
import { completerReasons, standingOf } from "./gates";
import { copiesOf, linesOf, payItems } from "./items";
import { payFromEscrow } from "./money";
import { notifyPlayerContract } from "./notify";
import { creditsRewardView } from "./rewards";
import { completedInTime, syncOffers } from "./slots";
import {
	isOwnJob,
	NO_FACTS,
	NO_PROFILE,
	type TakeBlock,
	takeBlockOf,
} from "./take-rules";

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
 * Payouts `authorId` made to the player in the window, plus the jobs of that
 * author they hold now. Each of those is paid at its turn-in, so one more could
 * be finished for nothing.
 */
export async function payoutsAndHeld(
	authorId: Id,
	userId: Id,
	now: Date,
	session?: mongoose.ClientSession
): Promise<number> {
	const paid = await recentPayouts(authorId, userId, now, session);
	const jobs = await PlayerContractModel.distinct("contractId", {
		authorId,
		settledAt: null,
	}).session(session ?? null);
	const held = await ContractRunModel.countDocuments(
		{
			contractId: { $in: jobs },
			status: { $in: ["active", "complete"] },
			userId,
		},
		session ? { session } : {}
	);
	return paid + held;
}

/**
 * Why a player may not take this job (empty: allowed). Shared by the accept
 * event and the web detail page, so both say the same thing; the board
 * applies the same rules (./take-rules.ts) to every job it lists.
 */
export async function takeBlockers(
	pc: { _id: Id; authorId: Id; authorSteamId: string; contractId: Id },
	player: { steamId: string; userId: Id },
	now: Date,
	session?: mongoose.ClientSession
): Promise<TakeBlock> {
	if (isOwnJob(pc, player)) {
		return takeBlockOf(pc, player, NO_FACTS);
	}
	const standing = await standingOf(player.userId, now, session);
	const gates = standing ? completerReasons(standing) : [NO_PROFILE];
	if (gates.length > 0) {
		return takeBlockOf(pc, player, { ...NO_FACTS, gates });
	}
	const [authorBlocked = false] = await transferBlocked(
		[{ steamId: pc.authorSteamId, userId: pc.authorId }],
		now,
		session
	);
	if (authorBlocked) {
		return takeBlockOf(pc, player, { ...NO_FACTS, authorBlocked });
	}
	const runs = { contractId: pc.contractId, userId: player.userId };
	const taken = await ContractRunModel.exists(runs).session(session ?? null);
	if (taken) {
		return takeBlockOf(pc, player, { ...NO_FACTS, taken: true });
	}
	const paid = await payoutsAndHeld(pc.authorId, player.userId, now, session);
	return takeBlockOf(pc, player, { ...NO_FACTS, paid });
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

export interface TurnInResult {
	name: string;
	rewards: RewardView[];
	skipped: string[];
	/** Why nothing was paid. Unset: it paid. The website says it (the game reads `skipped`). */
	unpaid?: string;
}

/** Nothing is paid: the run is closed and its slot offered again. */
async function unpaid(ctx: EventCtx, pcId: Id, reason: string) {
	await syncOffers(pcId, ctx.receivedAt, ctx.session);
	ctx.audit({ playerContractUnpaid: reason });
	return { rewards: [] as RewardView[], skipped: [reason], unpaid: reason };
}

/**
 * What the finished bonus steps of a run pay. Read in the transaction that
 * flipped the run: a counter that would still finish one writes the run too, so
 * it conflicts and comes before the turn-in or not at all. Never more than the
 * author paid in for one completion.
 */
async function bonusOf(
	runId: Id,
	paidInCents: number,
	session: mongoose.ClientSession
): Promise<number> {
	if (paidInCents === 0) {
		return 0;
	}
	const tasks = await ContractTaskModel.find(
		{ runId },
		{ data: 1, goal: 1, progress: 1 },
		{ session }
	).lean();
	return Math.min(earnedBonusCents(tasks), paidInCents);
}

/** `contracts.turnIn` of a player contract (the run is already flipped to rewarded). */
export async function payPlayerTurnIn(
	ctx: EventCtx,
	run: TurnInRun,
	info: Pick<ContractInfo, "id" | "name">
): Promise<Omit<TurnInResult, "name">> {
	const pc = await PlayerContractModel.findOne({ contractId: info.id }, null, {
		session: ctx.session,
	}).lean();
	if (!pc) {
		throw new Error(`player contract of ${String(info.id)} missing`);
	}
	const steamId = ctx.steamId as string;
	// The finished run stays: it can be turned in when the trade ban ends. An
	// author banned after the accept still pays for the work, from the escrow.
	await requireMayTrade(ctx, { steamId, userId: run.userId });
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
	if ((pc.completions ?? 0) >= pc.slots) {
		// Read and written in this transaction, so two late runs cannot both pass.
		return await unpaid(ctx, pc._id, "Every slot is paid out: not paid.");
	}
	// Contracts from before #1795 have no `bonusCents`.
	const bonusCents = await bonusOf(run._id, pc.bonusCents ?? 0, ctx.session);
	const cents = pc.rewardCents + bonusCents;
	const paid = await payFromEscrow(
		pc._id,
		run.userId,
		cents,
		{ eventId: ctx.eventId, runId: String(run._id) },
		ctx.session
	);
	if (paid === null) {
		// Escrow already settled (a run completed in time but reported very late).
		return await unpaid(
			ctx,
			pc._id,
			"This contract has no escrow left: not paid."
		);
	}
	try {
		// Unique per run and per (job, player): a second payout aborts the transaction.
		await PlayerContractPayoutModel.create(
			[
				{
					authorId: pc.authorId,
					bonusCents,
					cents,
					completerId: run.userId,
					completerSteamId: steamId,
					itemRewards: linesOf(pc),
					paidAt: ctx.receivedAt,
					playerContractId: pc._id,
					runId: run._id,
				},
			],
			{ session: ctx.session }
		);
	} catch (error) {
		if (isDuplicateKeyError(error)) {
			return ctx.reject(
				"ALREADY_PAID",
				"You were already paid for this contract."
			);
		}
		throw error;
	}
	if (paid.credits !== null) {
		ctx.budget("p2pTransfersCents", cents);
		ctx.hot(steamId, "wallet.credits", paid.credits);
	}
	await meterP2pPair(ctx, pc.authorSteamId, steamId);
	const items = await payItems(ctx, pc, { steamId, userId: run.userId });
	const completer = await ProfileModel.findOne(
		{ userId: run.userId },
		{ name: 1 },
		{ session: ctx.session }
	).lean();
	await notifyPlayerContract(
		pc.authorId,
		pc,
		{
			cents,
			completer: completer?.name || "A player",
			items: items.rewards.map((r) => r.label),
			kind: "completed",
		},
		ctx.session
	);
	const copies = copiesOf(linesOf(pc));
	ctx.audit({
		...(bonusCents > 0 ? { playerContractBonusCents: bonusCents } : {}),
		playerContractPaidCents: cents,
		...(copies > 0 ? { playerContractPaidItems: copies } : {}),
	});
	if (copies > 0) {
		// The line that shows on the server that a reward item was handed over.
		ctx.afterCommit(() =>
			logEvent("info", {
				action: "workshop_contracts.items_paid",
				workshopContract: { copies, held: pc.itemsHeld, id: String(pc._id) },
			})
		);
	}
	return {
		rewards: [
			...(cents > 0 ? [await creditsRewardView(cents, ctx.session)] : []),
			...items.rewards,
		],
		skipped: items.skipped,
	};
}
