// Completes daily contracts (quests) and pays them, once: from a counter that
// reaches the goal (./quests.ts) or for a row that is already there (#1434).
import { GameQuestStateModel, PlayerQuestModel, ProfileModel } from "@hype/db";
import { QUESTS } from "@hype/game-contract";

import { syncTiersSoon } from "../../achievements/sync-soon";
import { addGuildXp } from "../../guilds/xp";
import { paySponsored } from "../../sponsored-quests/payout";
import type { EventCtx } from "../core/registry";
import type { Reward } from "../core/rewards";
import { type BattlepassStatus, battlepassStatus } from "./battlepass";
import {
	type ActiveQuest,
	goalOf,
	isFull,
	isHard,
	loadActive,
	QUEST_STATUS,
	type QuestOwner,
	questReward,
	rarityField,
} from "./quest-rows";

const MILLI_XP = 1000;

/** A sponsored quest pays its credits (#174). False: it pays nothing. */
async function sponsorPaid(
	ctx: EventCtx,
	owner: QuestOwner,
	a: ActiveQuest
): Promise<boolean> {
	const sponsor = a.quest?.sponsor;
	if (!sponsor || (await paySponsored(ctx, owner, a.pq._id, sponsor))) {
		return true;
	}
	await PlayerQuestModel.updateOne(
		{ _id: a.pq._id },
		{ $set: { status: QUEST_STATUS.retired }, $unset: { completedAt: 1 } },
		{ session: ctx.session }
	);
	ctx.touch(owner.steamId, "quests");
	return false;
}

export async function completeQuest(
	ctx: EventCtx,
	owner: QuestOwner,
	a: ActiveQuest,
	goal: number,
	bp: BattlepassStatus
): Promise<void> {
	const { session } = ctx;
	const done = await PlayerQuestModel.updateOne(
		{ _id: a.pq._id, status: QUEST_STATUS.active },
		{
			$set: {
				completedAt: ctx.occurredAt,
				progress: goal,
				status: QUEST_STATUS.completed,
			},
		},
		{ session }
	);
	if (done.modifiedCount === 0 || !(await sponsorPaid(ctx, owner, a))) {
		return;
	}
	const profile = await ProfileModel.findOneAndUpdate(
		{ userId: owner.userId },
		{ $inc: { "stats.questsCompleted": 1 } },
		{ projection: { stats: 1 }, returnDocument: "after", session }
	).lean<{ stats?: { questsCompleted?: number } }>();
	ctx.hot(
		owner.steamId,
		"stats.questsCompleted",
		profile?.stats?.questsCompleted ?? 0
	);
	// The Contractor coin counts these with the contract runs.
	syncTiersSoon(owner.userId, session);
	const state = await GameQuestStateModel.findOne(
		{ userId: owner.userId },
		{ milestone: 1 },
		{ session }
	).lean<{ milestone?: number }>();
	const milestone = ((state?.milestone ?? 0) + 1) % QUESTS.milestoneSize;
	await GameQuestStateModel.updateOne(
		{ userId: owner.userId },
		{
			$set: {
				lastCompletedAt: ctx.occurredAt,
				milestone,
				steamId: owner.steamId,
			},
			$setOnInsert: { lastDropAt: null, lastReplaceAt: null },
		},
		{ session, upsert: true }
	);
	const reward = questReward(a.quest, bp);
	const rewards: Reward[] =
		reward.xp > 0
			? [
					{
						baseMilliXp: reward.xp * MILLI_XP,
						kind: "xp",
						reason: "questCompleted",
					},
				]
			: [];
	if (reward.battlepassXp > 0) {
		rewards.push({ amount: reward.battlepassXp, kind: "battlepassXp" });
	}
	if (reward.gems > 0) {
		rewards.push({ amount: reward.gems, kind: "gems" });
	}
	const summary = await ctx.rewards.grant(owner.userId, rewards, {
		reason: "quests.completed",
		ref: { id: a.pq._id, type: "PlayerQuest" },
	});
	await addGuildXp(
		{
			at: ctx.occurredAt,
			id: a.pq._id,
			source: "daily",
			userId: owner.userId,
		},
		session
	);
	ctx.touch(owner.steamId, "quests");
	ctx.notice(owner.steamId, "quests.completed", {
		battlepassXp: reward.battlepassXp,
		description: a.quest?.description ?? "",
		gems: reward.gems,
		hard: isHard(a.quest),
		milestone,
		playerQuestId: String(a.pq._id),
		questId: String(a.pq.questId),
		...rarityField(a.quest),
		xp: summary.xp,
	});
}

/**
 * Completes and pays every quest already at or over its goal; returns their
 * ids. The plugin sends only the progress still missing, so it never sends a
 * counter for a full quest and `applyQuestEntry` alone would leave it active
 * for good (titantf/titan#1434: progress imported from Titan 2, a goal lowered
 * by staff). Pays once: `completeQuest` claims the row by its active status.
 */
export async function settleFull(
	ctx: EventCtx,
	owner: QuestOwner,
	active?: readonly ActiveQuest[]
): Promise<Set<string>> {
	const full = (active ?? (await loadActive(owner, ctx.session))).filter(
		isFull
	);
	const settled = new Set<string>();
	for (const a of full) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered writes; a completion can end the battle pass
		const bp = await battlepassStatus(
			owner.userId,
			ctx.occurredAt,
			ctx.session
		);
		await completeQuest(ctx, owner, a, goalOf(a.quest), bp);
		settled.add(String(a.pq._id));
	}
	return settled;
}
