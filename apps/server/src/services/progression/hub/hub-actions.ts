// What a player can do from the contracts hub. Each action runs the SAME
// game handler the in-game menu uses (`contracts.turnIn`, `contracts.abandon`,
// `quests.pin`, `quests.report`) through `runSiteAction`: one transaction, the
// server decides everything from its own data, nothing from the request but
// the id. Claiming pays exactly once (the run moves `complete` to `rewarded`
// with a conditional update); dropping charges the fee once (`active` to
// `abandoned`); both only ever match a run of the signed-in player.
import {
	QUEST_REPORT_LABELS,
	QUEST_REPORT_MAX,
} from "@hype/contracts/contract-time";
import type { HubReward, QuestReportBody } from "@hype/contracts/contracts-hub";
import { DomainError } from "@hype/contracts/errors";
import { mongoose, PlayerQuestModel, QuestReportModel } from "@hype/db";
import { InsufficientFunds } from "@hype/db/lib/wallet";
import { cleanString } from "@hype/game-contract";

import {
	applyAbandon,
	applyTurnIn,
} from "../../game/challenges-contracts/contracts";
import { runSiteAction } from "../../game/core/site-ctx";
import {
	pinQuest,
	QUEST_STATUS,
	reportQuest,
} from "../../game/quests-law/quests";
import { hubRewardsOf, itemImages } from "./hub-parts";

const oid = (id: string) => new mongoose.Types.ObjectId(id);

/** Claim the rewards of a finished contract run. */
export async function claimContract(
	userId: string,
	runId: string
): Promise<{ name: string; rewards: HubReward[] }> {
	const result = await runSiteAction(
		{
			ledgerRef: { id: oid(runId), type: "ContractRun" },
			type: "site.contracts.turnIn",
			userId,
		},
		(ctx) => applyTurnIn(ctx, { runId })
	);
	const images = await itemImages(result.rewards);
	return { name: result.name, rewards: hubRewardsOf(result.rewards, images) };
}

/**
 * Drop the running contract (the fee, if any, is charged once). Too few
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
					$or: [{ userId: owner.userId }, { steamId: owner.steamId }],
					_id: oid(playerQuestId),
					status: QUEST_STATUS.active,
				},
				{ $set: { updatedAt: ctx.occurredAt } },
				{ projection: { questId: 1 }, session: ctx.session }
			).lean<{ questId: mongoose.Types.ObjectId }>();
			if (!held) {
				return ctx.reject("NOT_FOUND", "Not one of your active quests.");
			}
			const already = await QuestReportModel.exists({
				$or: [{ userId: owner.userId }, { steamId: owner.steamId }],
				questId: held.questId,
			}).session(ctx.session);
			if (already) {
				return ctx.reject(
					"ALREADY_REPORTED",
					"You have already reported this quest."
				);
			}
			return await reportQuest(ctx, {
				message: reportText(body),
				questId: String(held.questId),
			});
		}
	);
}
