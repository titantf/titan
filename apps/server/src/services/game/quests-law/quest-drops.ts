// The server-side drop check: when a player finds a quest, and which one.
import { GameQuestStateModel, PlayerQuestModel } from "@hype/db";
import { QUESTS } from "@hype/game-contract";

import type { EventCtx } from "../core/registry";
import { settleFull } from "./quest-complete";
import { expireOver } from "./quest-expiry";
import {
	dropPicks,
	type HeldCount,
	insertQuest,
	pickQuest,
} from "./quest-pick";
import {
	hasPlusAt,
	isPaused,
	isPlusOnly,
	loadActive,
	QUEST_STATUS,
	type QuestOwner,
} from "./quest-rows";
import { MS } from "./quest-values";

/* ------------------------------- drop check -------------------------------- */

export interface DropResult {
	dropped: number;
	replaced: number;
}

/**
 * Legacy `Timer_DropQuests` + `T_CheckQuests`: one new quest every 3 h while
 * fewer than the player's limit are active (5, or 8 with Titan+, which also
 * brings the ones for members: `dropPicks`; `lastDropAt` only moves when a
 * quest dropped, so a completion frees a slot at the next check), and every
 * active quest of a retired definition is replaced. Idempotent: guarded by
 * `lastDropAt`. A paused one (Titan+ ended, or its rule is on hold) is left as
 * it is and takes no slot. Quests already at their goal complete first (`settleFull`), so a full one is
 * paid, not retired, and its slot is free for this drop. Then those whose time
 * ran out go (#349), a paused one too.
 */
export async function dropCheck(
	ctx: EventCtx,
	owner: QuestOwner,
	at: Date
): Promise<DropResult> {
	const { session } = ctx;
	const result: DropResult = { dropped: 0, replaced: 0 };
	const all = await loadActive(owner, session);
	const settled = await settleFull(ctx, owner, all);
	const open = all.filter((a) => !settled.has(String(a.pq._id)));
	const active = await expireOver(ctx, owner, open, at);
	const held = active.map((a) => a.pq.questId);
	const member = await hasPlusAt(owner, at, session);
	const count: HeldCount = { normal: 0, plus: 0 };
	for (const a of active.filter((q) => !isPaused(q, member))) {
		const plusOnly = isPlusOnly(a);
		const kind = plusOnly ? "plus" : "normal";
		if (!a.def?.retired) {
			count[kind] += 1;
			continue;
		}
		// biome-ignore lint/performance/noAwaitInLoops: sequential picks must not repeat a quest
		const next = await pickQuest(ctx, held, { plusOnly });
		await PlayerQuestModel.updateOne(
			{ _id: a.pq._id, status: QUEST_STATUS.active },
			{ $set: { status: QUEST_STATUS.retired } },
			{ session }
		);
		if (next) {
			await insertQuest(owner, next, at, session);
			held.push(next._id);
			count[kind] += 1;
		}
		result.replaced += 1;
	}
	const state = await GameQuestStateModel.findOne(
		{ userId: owner.userId },
		{ lastDropAt: 1 },
		{ session }
	).lean<{ lastDropAt?: Date | null }>();
	const lastDropAt = state?.lastDropAt ?? null;
	const due =
		!lastDropAt ||
		at.getTime() - lastDropAt.getTime() >= QUESTS.dropIntervalSeconds * MS;
	const picks = due ? await dropPicks(ctx, held, count, member) : [];
	if (picks.length > 0) {
		const claimed = await GameQuestStateModel.updateOne(
			{ lastDropAt, userId: owner.userId },
			{
				$set: { lastDropAt: at, steamId: owner.steamId },
				$setOnInsert: { milestone: 0 },
			},
			{ session, upsert: !state }
		);
		if (claimed.modifiedCount + claimed.upsertedCount > 0) {
			for (const quest of picks) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction, ordered writes
				await insertQuest(owner, quest, at, session);
			}
			result.dropped = picks.length;
		}
	}
	if (result.dropped + result.replaced > 0) {
		ctx.touch(owner.steamId, "quests");
		ctx.notice(owner.steamId, "quests.dropped", result);
	}
	return result;
}
