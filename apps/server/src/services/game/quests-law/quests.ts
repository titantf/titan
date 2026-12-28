// Quests (legacy `titan/quest/*`): the `quests` snapshot section, the
// server-side drop check, `quest:` counters (progress, completion, rewards),
// `quests.pin`, `quests.replace`, `quests.report` and `alterQuest` (Quest Alter
// consumable, exported for the store domain).
//
// PlayerQuest.status: 0 active, 1 completed, 2 retired (replaced by the drop
// check), 3 replaced by the player, 4 expired (./quest-expiry.ts).
import {
	GameQuestStateModel,
	PlayerQuestModel,
	ProfileModel,
	QuestModel,
	QuestReportModel,
} from "@hype/db";
import { QUESTS, type QuestSummary } from "@hype/game-contract";

import { setTracked } from "../challenges-contracts/player-tracking";
import type { EventCtx } from "../core/registry";
import { settleFull } from "./quest-complete";
import { isOver } from "./quest-expiry";
import { insertQuest, pickQuest } from "./quest-pick";
import {
	hasPlusAt,
	isHard,
	isPlusOnly,
	loadActive,
	QUEST_STATUS,
	type QuestOwner,
	rarityField,
} from "./quest-rows";
import { type Id, MS, toId } from "./quest-values";

export { applyQuestCounters } from "./quest-counters";
export { type DropResult, dropCheck } from "./quest-drops";
export { loadQuestsSection, type QuestProfile } from "./quest-section";

/* --------------------------------- events ---------------------------------- */

function requireOwner(ctx: EventCtx): QuestOwner {
	if (!(ctx.steamId && ctx.userId)) {
		return ctx.reject("PROFILE_NOT_FOUND");
	}
	return { steamId: ctx.steamId, userId: ctx.userId };
}

export async function pinQuest(
	ctx: EventCtx,
	payload: { pinned: boolean; playerQuestId: string }
) {
	requireOwner(ctx);
	// A pin is tracking on the side panel (#748): one list with the rest.
	const done = await setTracked(
		ctx,
		{ id: payload.playerQuestId, kind: "quest" },
		payload.pinned
	);
	return { pinned: done.tracked, playerQuestId: payload.playerQuestId };
}

export async function replaceQuest(
	ctx: EventCtx,
	payload: { mode: "same" | "different"; playerQuestId: string }
): Promise<{
	quest: QuestSummary;
	replacedId: string;
	replaceAvailableAt: number;
}> {
	const owner = requireOwner(ctx);
	const { session } = ctx;
	const active = await loadActive(owner, session);
	const wanted = String(toId(payload.playerQuestId));
	const current = active.find(
		(a) => String(a.pq._id) === wanted && !isOver(a.pq, ctx.occurredAt)
	);
	if (!current) {
		return ctx.reject("NOT_FOUND", "Not one of your active daily contracts");
	}
	const plusOnly = isPlusOnly(current);
	if (plusOnly && !(await hasPlusAt(owner, ctx.occurredAt, session))) {
		return ctx.reject(
			"PLUS_REQUIRED",
			"This daily contract is only for Titan+ members"
		);
	}
	if (await runningReplaceWait(owner.userId, ctx.occurredAt, session)) {
		return ctx.reject(
			"COOLDOWN",
			"You can replace one daily contract every 6 hours"
		);
	}
	const type = current.def?.type ?? "";
	const mode = payload.mode === "same" ? { eq: type } : { ne: type };
	const next = await pickQuest(
		ctx,
		active.map((a) => a.pq.questId),
		// There are few Titan+ ones, so any other of them will do.
		{ plusOnly, type: plusOnly ? null : mode }
	);
	if (!next) {
		return ctx.reject(
			"NO_QUEST_AVAILABLE",
			"No daily contract fits this replacement"
		);
	}
	// A quest at its goal completes and pays; only an unfinished one is dropped.
	const settled = await settleFull(ctx, owner);
	if (!settled.has(wanted)) {
		await PlayerQuestModel.updateOne(
			{ _id: current.pq._id, status: QUEST_STATUS.active },
			{ $set: { status: QUEST_STATUS.replaced } },
			{ session }
		);
	}
	const id = await insertQuest(owner, next, ctx.occurredAt, session);
	await GameQuestStateModel.updateOne(
		{ userId: owner.userId },
		{
			$set: { lastReplaceAt: ctx.occurredAt, steamId: owner.steamId },
			$setOnInsert: { lastDropAt: null, milestone: 0 },
		},
		{ session, upsert: true }
	);
	ctx.touch(owner.steamId, "quests");
	const quest: QuestSummary = {
		description: next.description,
		goal: Math.max(1, Math.trunc(next.points)),
		hard: isHard(next),
		id: String(id),
		questId: String(next._id),
		...rarityField(next),
	};
	ctx.notice(owner.steamId, "quests.replaced", quest);
	return {
		quest,
		replaceAvailableAt:
			Math.floor(ctx.occurredAt.getTime() / MS) + QUESTS.replaceCooldownSeconds,
		replacedId: wanted,
	};
}

export async function reportQuest(
	ctx: EventCtx,
	payload: { message: string; questId: string }
): Promise<{ reportId: string }> {
	const owner = requireOwner(ctx);
	const quest = await QuestModel.exists({ _id: toId(payload.questId) }).session(
		ctx.session
	);
	if (!quest) {
		return ctx.reject("NOT_FOUND", "Unknown daily contract");
	}
	const [report] = await QuestReportModel.create(
		[
			{
				createdAt: ctx.occurredAt,
				description: payload.message,
				questId: toId(payload.questId),
				steamId: owner.steamId,
				userId: owner.userId,
			},
		],
		{ session: ctx.session }
	);
	return { reportId: String(report?._id) };
}

/** The last replace, while its 6 h wait still runs at `at`; null when a replace is free. */
async function runningReplaceWait(
	userId: Id,
	at: Date,
	session: EventCtx["session"]
): Promise<Date | null> {
	const state = await GameQuestStateModel.findOne(
		{ userId },
		{ lastReplaceAt: 1 },
		{ session }
	).lean<{ lastReplaceAt?: Date | null }>();
	const last = state?.lastReplaceAt ?? null;
	return last &&
		at.getTime() - last.getTime() < QUESTS.replaceCooldownSeconds * MS
		? last
		: null;
}

/**
 * Quest Alter consumable (exported for the store domain's `store.use`): resets
 * the replace cooldown (legacy `UPDATE user SET quest_lastreplace = 0`). With
 * no wait to reset it is refused (QUEST_REPLACE_READY) and the unit is kept.
 */
export async function alterQuest(
	ctx: EventCtx,
	userId: Id
): Promise<{ replaceAvailableAt: null }> {
	const uid = toId(userId);
	if (!(await runningReplaceWait(uid, ctx.occurredAt, ctx.session))) {
		return ctx.reject(
			"QUEST_REPLACE_READY",
			"You can already replace a daily contract. The item was not consumed."
		);
	}
	const profile = await ProfileModel.findOne(
		{ userId: uid },
		{ steamId: 1 },
		{ session: ctx.session }
	).lean<{ steamId?: string }>();
	await GameQuestStateModel.updateOne(
		{ userId: uid },
		{
			$set: { lastReplaceAt: null },
			$setOnInsert: {
				lastDropAt: null,
				milestone: 0,
				steamId: profile?.steamId,
			},
		},
		{ session: ctx.session, upsert: true }
	);
	if (profile?.steamId) {
		ctx.touch(profile.steamId, "quests");
	}
	return { replaceAvailableAt: null };
}
