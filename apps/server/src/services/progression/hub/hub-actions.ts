// What a player can do from the contracts hub. Each action runs the SAME
// game handler the in-game menu uses (`contracts.accept`, `contracts.turnIn`,
// `contracts.abandon`, `quests.pin`, `quests.report`) through `runSiteAction`:
// one transaction, the
// server decides everything from its own data, nothing from the request but
// the id and the entry fee the player confirmed (#214), which has to match
// the contract's own. Taking a contract deletes one live offer (first come, first served)
// and opens the run, behind the game's gates (contract places, level,
// rank, the side contract cap). Claiming pays exactly once (the run moves
// `complete` to `rewarded` with a conditional update); dropping charges the
// fee once (`active` to `abandoned`); both only ever match a run of the
// signed-in player.
import type { EntryFee } from "@hype/contracts/contract-entry-fee";
import {
	QUEST_REPORT_LABELS,
	QUEST_REPORT_MAX,
} from "@hype/contracts/contract-time";
import type { HubReward, QuestReportBody } from "@hype/contracts/contracts-hub";
import { DomainError } from "@hype/contracts/errors";
import { mongoose, PlayerQuestModel, QuestReportModel } from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { cleanString } from "@hype/game-contract";

import { liveOfferGroups } from "../../game/challenges-contracts/contract-offers";
import { pinContract } from "../../game/challenges-contracts/contract-pin";
import {
	applyAbandon,
	applyAccept,
	applyTurnIn,
} from "../../game/challenges-contracts/contracts";
import { trackNewRun } from "../../game/challenges-contracts/player-tracking";
import { runSiteAction, SiteActionError } from "../../game/core/site-ctx";
import { notOver } from "../../game/quests-law/quest-expiry";
import { QUEST_STATUS } from "../../game/quests-law/quest-rows";
import { pinQuest, reportQuest } from "../../game/quests-law/quests";
import { isGuildPick } from "../../guilds/guild-picks";
import { hubRewardsOf, itemImages } from "./hub-parts";

const oid = (id: string) => new mongoose.Types.ObjectId(id);

/**
 * What the site says for a refused take, by code. The game's own words stay
 * for the gates that already explain themselves (places, level, rank, player jobs).
 */
const TAKE_REFUSALS: Record<string, string> = {
	CONTRACT_DISABLED: "This contract is no longer on the Contract market.",
	FEE_CHANGED:
		"The entry fee of this contract has changed. Nothing was charged. Look at the new price and take it again.",
	FEE_UNCONFIRMED:
		"This contract has an entry fee now. Nothing was charged. Reload the page to see the price.",
	NO_TASKS: "This contract has no tasks yet, so it cannot be taken.",
	OFFER_GONE:
		"Every copy of this contract has been taken. The Contract market restocks at 00:00 UTC.",
	PROFILE_NOT_FOUND:
		"Join a Titan server once to set up your profile, then take contracts here.",
	SIDE_LIMIT:
		"You have used all of today's side contracts. The count starts again at 00:00 UTC.",
};

/**
 * Take a contract off the board: the soonest live offer of `contractId`, or
 * another one when someone took it first. `fee` is the entry fee the player
 * confirmed, charged in the same transaction. Answers the run that started.
 */
export async function takeContract(
	userId: string,
	contractId: string,
	fee?: EntryFee,
	now = new Date()
): Promise<{ deadline: Date; name: string; runId: string }> {
	try {
		// A pick of the player's guild needs no board offer (#797); applyAccept
		// checks it again inside the transaction and leaves the board alone.
		const picked = await isGuildPick(oid(userId), contractId, now);
		const group = picked
			? null
			: (await liveOfferGroups(now, oid(contractId))).get(contractId);
		if (!(picked || group)) {
			throw new SiteActionError(409, "OFFER_GONE");
		}
		const result = await runSiteAction(
			{
				ledgerRef: { id: oid(contractId), type: "Contract" },
				now,
				type: "site.contracts.accept",
				userId,
			},
			async (ctx) => {
				const run = await applyAccept(ctx, {
					contractId,
					...(fee ? { fee } : {}),
					// The event needs an id; a guild pick never reads it.
					offerId: String(group?.offerId ?? contractId),
				});
				// Tracked on the side panel when the player keeps that on (#748).
				await trackNewRun(ctx, run.runId);
				return run;
			}
		);
		return {
			deadline: new Date(result.deadline * 1000),
			name: result.name,
			runId: result.runId,
		};
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			throw new DomainError(
				409,
				error.code,
				`You do not have enough ${error.currency} for the entry fee of this contract.`,
				{ currency: error.currency, required: error.required },
				{ cause: error }
			);
		}
		const words =
			error instanceof SiteActionError ? TAKE_REFUSALS[error.code] : undefined;
		if (error instanceof SiteActionError && words) {
			// biome-ignore lint/style/useErrorCause: `cause` is passed in the options argument
			throw new DomainError(error.status, error.code, words, undefined, {
				cause: error,
			});
		}
		throw error;
	}
}

/**
 * Claim the rewards of a finished contract run. `unpaid`: why a Workshop
 * contract paid nothing (it is closed all the same).
 */
export async function claimContract(
	userId: string,
	runId: string
): Promise<{ name: string; rewards: HubReward[]; unpaid?: string }> {
	const result = await runSiteAction(
		{
			ledgerRef: { id: oid(runId), type: "ContractRun" },
			type: "site.contracts.turnIn",
			userId,
		},
		(ctx) => applyTurnIn(ctx, { runId })
	);
	const images = await itemImages(result.rewards);
	return {
		name: result.name,
		rewards: hubRewardsOf(result.rewards, images),
		...(result.unpaid ? { unpaid: result.unpaid } : {}),
	};
}

/**
 * Drop a running contract (the fee, if any, is charged once). Too few
 * credits for the fee is a refusal of the drop like in game (the event's
 * INSUFFICIENT_FUNDS rejection): 409, the run stays active.
 */
export async function dropContract(
	userId: string,
	runId: string
): Promise<{ chargedCents: number; name: string }> {
	try {
		const result = await runSiteAction(
			{
				ledgerRef: { id: oid(runId), type: "ContractRun" },
				type: "site.contracts.abandon",
				userId,
			},
			(ctx) => applyAbandon(ctx, { runId })
		);
		return { chargedCents: result.chargedCents, name: result.name };
	} catch (error) {
		if (error instanceof InsufficientFunds) {
			// biome-ignore lint/style/useErrorCause: `cause` is passed in the options argument
			throw new DomainError(
				409,
				error.code,
				error.message,
				{ currency: error.currency, required: error.required },
				{ cause: error }
			);
		}
		throw error;
	}
}

/** Pin or unpin one of the player's active quests (shown first in game too). */
export async function pinHubQuest(
	userId: string,
	playerQuestId: string,
	pinned: boolean
): Promise<void> {
	await runSiteAction(
		{
			ledgerRef: { id: oid(playerQuestId), type: "PlayerQuest" },
			type: "site.quests.pin",
			userId,
		},
		(ctx) => pinQuest(ctx, { pinned, playerQuestId })
	);
}

/**
 * Track or untrack one of the player's open contract runs (job, side or
 * class contract). Quests pin through `pinHubQuest`: they are another store.
 */
export async function pinHubContract(
	userId: string,
	runId: string,
	pinned: boolean
): Promise<void> {
	await runSiteAction(
		{
			ledgerRef: { id: oid(runId), type: "ContractRun" },
			type: "site.contracts.pin",
			userId,
		},
		(ctx) => pinContract(ctx, { pinned, runId })
	);
}

/** The stored report: reason, then the player's words, cleaned and cut to 256. */
export function reportText(body: QuestReportBody): string {
	const label = QUEST_REPORT_LABELS[body.reason];
	const text = body.message ? `${label}: ${body.message}` : label;
	return cleanString(QUEST_REPORT_MAX).parse(text);
}

/**
 * Report one of the player's ACTIVE quests (only a quest the player holds,
 * once per quest). The held quest is written in the same transaction, so two
 * reports at once conflict and the second sees the first.
 */
export async function reportHubQuest(
	userId: string,
	playerQuestId: string,
	body: QuestReportBody
): Promise<void> {
	await runSiteAction(
		{
			ledgerRef: { id: oid(playerQuestId), type: "PlayerQuest" },
			type: "site.quests.report",
			userId,
		},
		async (ctx) => {
			const owner = { steamId: ctx.steamId as string, userId: ctx.userId };
			const held = await PlayerQuestModel.findOneAndUpdate(
				{
					...notOver(ctx.occurredAt),
					$or: [{ userId: owner.userId }, { steamId: owner.steamId }],
					_id: oid(playerQuestId),
					status: QUEST_STATUS.active,
				},
				{ $set: { updatedAt: ctx.occurredAt } },
				{ projection: { questId: 1 }, session: ctx.session }
			).lean<{ questId: mongoose.Types.ObjectId }>();
			if (!held) {
				return ctx.reject(
					"NOT_FOUND",
					"Not one of your active daily contracts."
				);
			}
			const already = await QuestReportModel.exists({
				$or: [{ userId: owner.userId }, { steamId: owner.steamId }],
				questId: held.questId,
			}).session(ctx.session);
			if (already) {
				return ctx.reject(
					"ALREADY_REPORTED",
					"You have already reported this daily contract."
				);
			}
			return await reportQuest(ctx, {
				message: reportText(body),
				questId: String(held.questId),
			});
		}
	);
}
