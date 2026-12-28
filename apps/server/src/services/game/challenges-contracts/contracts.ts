// Contracts / ConTracker (legacy titan/contract/*):
// `contracts.accept` / `contracts.abandon` / `contracts.turnIn` (immediate; the
// website runs them through `runSiteAction`). A player holds several contracts
// at once (#1858): only running ones take a place, a finished one frees it.
// The snapshot section: ./contract-section.ts. Progress: ./contract-counters.ts.
// Offers: ./contract-offers.ts. Overdue and expiry sweep: ./contract-sweep.ts.
// Player jobs (paid by their author) branch to ./player-jobs.ts: gates on
// accept, payout from escrow on turn-in (never the reward kernel), the slot
// back on abandon.
import {
	ContractRunModel,
	ContractTaskModel,
	GameContractSlotModel,
	type mongoose,
} from "@hype/db";
import { debit } from "@hype/db/lib/wallet";
import type {
	contractsAbandon,
	contractsAccept,
	contractsTurnIn,
} from "@hype/game-contract";
import type { z } from "zod";

import { earnFromEvent } from "../../coloured-gems/earn";
import { guildPicksOf } from "../../guilds/guild-picks";
import { addGuildXp } from "../../guilds/xp";
import type { TurnInResult } from "../../player-contracts/game";
import { releasePlayerSlots } from "../../player-contracts/slots";
import { shareThings } from "../../social/moment-events-site";
import type { EventCtx } from "../core/registry";
import { unix } from "./caps";
import { contractPlaces } from "./config";
import { chargeEntryFee, checkEntryFee } from "./contract-entry-fee";
import { dropFeeCents } from "./contract-fees";
import { checkAcceptGates, checkGuildTakes } from "./contract-gates";
import {
	contractInfos,
	contractRewards,
	ledgerRefOf,
	openRuns,
	runClock,
	tasksOf,
} from "./contract-info";
import { takeOffer } from "./contract-offers";
import { authorFor } from "./guild-author";
import { turnInPlayerJob } from "./player-jobs";
import { grantResolved } from "./rewards";

type Id = mongoose.Types.ObjectId;

const XP_REASON = "contract";

/* ---------------------------------- accept --------------------------------- */

/** Why nothing more can be taken, in game and on the website. */
const placesTaken = (places: number): string =>
	places === 1
		? "You already have a contract running. Finish or drop it first."
		: `All ${places} of your contract places are taken. Finish or drop one first.`;

export async function applyAccept(
	ctx: EventCtx,
	payload: z.infer<(typeof contractsAccept)["payload"]>
) {
	const userId = ctx.userId as Id;
	// Write the per-user slot first: concurrent accepts of one player conflict here.
	await GameContractSlotModel.updateOne(
		{ userId },
		{ $set: { userId } },
		{ session: ctx.session, upsert: true }
	);
	const held = await openRuns(userId, ctx.session);
	const running = held.filter((r) => r.status === "active").length;
	const places = await contractPlaces(userId, ctx.occurredAt, ctx.session);
	if (running >= places) {
		ctx.reject("ALREADY_ACTIVE", placesTaken(places));
	}
	// A contract the player's guild picked this week needs no board offer (#797).
	const picks = await guildPicksOf(userId, ctx.occurredAt, ctx.session);
	const pick = picks.find((p) => String(p.contractId) === payload.contractId);
	const offer = pick ? null : await takeOffer(ctx, payload);
	const contractId = pick?.contractId ?? offer?.contractId;
	if (!contractId) {
		ctx.reject("OFFER_GONE", "This contract is not available right now.");
	}
	if (held.some((r) => String(r.contractId) === String(contractId))) {
		ctx.reject(
			"ALREADY_HELD",
			"You already have this contract. Finish and claim it, or drop it, to take it again."
		);
	}
	// Also for a pick that was asked for by its board offer alone.
	if (picks.some((p) => String(p.contractId) === String(contractId))) {
		await checkGuildTakes(ctx, userId, contractId);
	}
	const info = (await contractInfos([contractId], ctx.session, true)).get(
		String(contractId)
	);
	if (!info) {
		ctx.reject(
			"CONTRACT_DISABLED",
			"This contract is not available right now."
		);
	}
	await checkAcceptGates(ctx, userId, info);
	const templates = await tasksOf({ contractId, runId: null }, ctx.session);
	if (templates.length === 0) {
		ctx.reject("NO_TASKS", "Failed to fetch tasks for this contract.");
	}
	const { entryFee } = info;
	checkEntryFee(ctx, entryFee, payload.fee);
	const [run] = await ContractRunModel.create(
		[
			{
				acceptedAt: ctx.occurredAt,
				category: info.category,
				contractId,
				...(entryFee ? { entryFee } : {}),
				offerId: offer?._id,
				playedSeconds: 0,
				score: 0,
				status: "active",
				steamId: ctx.steamId,
				userId,
			},
		],
		{ session: ctx.session }
	);
	if (!run) {
		throw new Error("contracts.accept: run insert failed");
	}
	if (entryFee) {
		await chargeEntryFee(ctx, run._id, entryFee);
	}
	await ContractTaskModel.insertMany(
		templates.map((t) => ({
			contractId,
			data: {
				...((t.data ?? {}) as Record<string, unknown>),
				templateId: String(t._id),
			},
			description: t.description ?? "",
			filter: t.filter,
			goal: t.goal ?? 0,
			lawModuleId: t.lawModuleId,
			progress: 0,
			runId: run._id,
		})),
		{ session: ctx.session }
	);
	await GameContractSlotModel.updateOne(
		{ userId },
		{ $set: { runId: run._id } },
		{ session: ctx.session }
	);
	ctx.touch(ctx.steamId as string, "contracts");
	return {
		...(info.acceptSound ? { acceptSound: info.acceptSound } : {}),
		author: await authorFor(info.author, userId),
		contractId: String(info.id),
		deadline: unix(runClock(ctx.occurredAt, info).deadline),
		level: info.level,
		name: info.name,
		runId: String(run._id),
	};
}

/* --------------------------------- abandon --------------------------------- */

export async function applyAbandon(
	ctx: EventCtx,
	payload: z.infer<(typeof contractsAbandon)["payload"]>
) {
	const userId = ctx.userId as Id;
	const run = await ContractRunModel.findOneAndUpdate(
		{ _id: payload.runId, status: "active", userId },
		{ $set: { status: "abandoned" } },
		{ projection: { acceptedAt: 1, contractId: 1 }, session: ctx.session }
	).lean();
	if (!run?.acceptedAt) {
		ctx.reject(
			"NOT_ACTIVE",
			"Unable to abandon contract as you are not on one."
		);
	}
	const info = (await contractInfos([run.contractId], ctx.session)).get(
		String(run.contractId)
	);
	const level = info?.level ?? 1;
	const fee = dropFeeCents(
		run.acceptedAt,
		info ?? { category: "job", level, timeLimit: 0 },
		ctx.occurredAt
	);
	if (fee > 0) {
		ctx.budget("creditsSpentCents", fee);
		const balance = await debit(userId, "credits", fee, {
			meta: { eventId: ctx.eventId, runId: String(run._id) },
			reason: `${ctx.origin === "site" ? "site" : "game"}:contracts.abandon`,
			ref: ledgerRefOf(ctx),
			session: ctx.session,
		});
		ctx.hot(ctx.steamId as string, "wallet.credits", balance);
	}
	if (info?.player) {
		// Abandon fee stays a sink (never paid to the author); the slot goes back.
		await releasePlayerSlots(info.id, ctx.receivedAt, ctx.session);
	}
	ctx.touch(ctx.steamId as string, "contracts");
	return {
		author: await authorFor(info?.author ?? "", userId),
		chargedCents: fee,
		level,
		name: info?.name ?? "",
	};
}

/* --------------------------------- turn in -------------------------------- */

export async function applyTurnIn(
	ctx: EventCtx,
	payload: z.infer<(typeof contractsTurnIn)["payload"]>
): Promise<TurnInResult> {
	const userId = ctx.userId as Id;
	const run = await ContractRunModel.findOneAndUpdate(
		{ _id: payload.runId, status: "complete", userId },
		{ $set: { rewardedAt: ctx.occurredAt, status: "rewarded" } },
		{
			projection: { acceptedAt: 1, completedAt: 1, contractId: 1 },
			session: ctx.session,
		}
	).lean();
	if (!run) {
		ctx.reject("NOT_COMPLETE", "This contract is not ready to turn in.");
	}
	const info = (await contractInfos([run.contractId], ctx.session)).get(
		String(run.contractId)
	);
	ctx.touch(ctx.steamId as string, "contracts");
	if (info?.player) {
		return await turnInPlayerJob(ctx, { ...run, userId }, info);
	}
	const rewards = await contractRewards(run.contractId, ctx.session);
	const { granted, skipped } = await grantResolved(ctx, userId, rewards, {
		earned: {
			kind: "contract",
			...(info?.name ? { name: info.name } : {}),
		},
		reason: "contracts.turnIn",
		xpReason: XP_REASON,
	});
	await addGuildXp(
		{ at: ctx.occurredAt, id: run._id, source: "contract", userId },
		ctx.session
	);
	// Our own contracts only: a player could write one to farm it (#184).
	await earnFromEvent(ctx, userId, "contract", {
		ref: { id: run._id, type: "ContractRun" },
	});
	if (info?.category === "class") {
		const { session } = ctx;
		await shareThings("contract_done", userId, [{ name: info.name }], {
			session,
		});
	}
	return { name: info?.name ?? "", rewards: granted, skipped };
}
