// The active daily contracts (quests) of a player as rows: who owns them, their
// goal, which ones the game shows and what they pay. Shared by ./quests.ts
// (snapshot, drop check, counters, events) and ./quest-complete.ts.
import { GameQuestDefModel, PlayerQuestModel, QuestModel } from "@hype/db";
import { QUESTS, type QuestReward } from "@hype/game-contract";

import type { ClientSession, ObjectId } from "../core/types";
import { type BattlepassStatus, battlepassOpen } from "./battlepass";
import { doableQuest } from "./outlive-quests";

export const QUEST_STATUS = {
	active: 0,
	completed: 1,
	replaced: 3,
	retired: 2,
} as const;

export interface QuestOwner {
	steamId: string;
	userId: ObjectId;
}

/** Legacy rows may carry only the SteamID64 (imported before the user signed in). */
export const ownerFilter = (o: QuestOwner) => ({
	$or: [{ userId: o.userId }, { steamId: o.steamId }],
});

interface QuestLean {
	_id: ObjectId;
	description?: string | null;
	filter?: unknown;
	points?: number | null;
	reward?: number | null;
}

interface PlayerQuestLean {
	_id: ObjectId;
	pinned?: boolean | null;
	progress?: number | null;
	questId: ObjectId;
	receivedAt?: Date | null;
}

export interface ActiveQuest {
	code: string;
	def: { retired: boolean; type: string } | null;
	pq: PlayerQuestLean;
	quest: QuestLean | null;
}

/** Active quests of a player, oldest first (the snapshot / hot-path order). */
export async function loadActive(
	owner: QuestOwner,
	session?: ClientSession
): Promise<ActiveQuest[]> {
	const rows = await PlayerQuestModel.find(
		{ ...ownerFilter(owner), status: QUEST_STATUS.active },
		{ pinned: 1, progress: 1, questId: 1, receivedAt: 1 },
		{ session }
	)
		.sort({ receivedAt: 1, createdAt: 1, _id: 1 })
		.limit(50)
		.lean<PlayerQuestLean[]>();
	const questIds = [...new Set(rows.map((r) => String(r.questId)))];
	const [quests, defs] = await Promise.all([
		QuestModel.find(
			{ _id: { $in: questIds } },
			{ description: 1, filter: 1, points: 1, reward: 1 },
			{ session }
		).lean<QuestLean[]>(),
		GameQuestDefModel.find(
			{ questId: { $in: questIds } },
			{ code: 1, questId: 1, retired: 1, type: 1 },
			{ session }
		).lean<
			{ code: string; questId: ObjectId; retired?: boolean; type?: string }[]
		>(),
	]);
	const questById = new Map(quests.map((q) => [String(q._id), q]));
	const defById = new Map(defs.map((d) => [String(d.questId), d]));
	return rows.map((pq) => {
		const def = defById.get(String(pq.questId));
		const quest = questById.get(String(pq.questId));
		return {
			code: def?.code ?? "",
			def: def ? { retired: def.retired ?? false, type: def.type ?? "" } : null,
			pq,
			quest: quest ? doableQuest(def?.code ?? "", quest) : null,
		};
	});
}

/** A quest's goal, or 0 when it has none (it can't complete). */
export const goalOf = (q: QuestLean | null) =>
	Math.max(0, Math.trunc(q?.points ?? 0));

/** Progress at or over the goal, so the quest is due to complete. */
export const isFull = (a: ActiveQuest) =>
	goalOf(a.quest) > 0 && Math.trunc(a.pq.progress ?? 0) >= goalOf(a.quest);

/** The (at most 5) quests the game shows and progresses. */
export const visible = (active: ActiveQuest[]) =>
	active
		.filter((a) => a.quest && (a.quest.points ?? 0) > 0)
		.slice(0, QUESTS.maxActive);

export const isHard = (q: QuestLean | null) => q?.reward === QUESTS.hardReward;

/**
 * Completion reward (legacy `T_CompleteQuest`): with an open battle pass,
 * 250 XP + `reward` BP XP only when `reward > 0` (a reward-0 quest paid
 * nothing); without one, `reward == 5` pays the normal tier and EVERY other
 * value (0, 7, 10, 15 …) the HARD tier (`StrEqual(sReward, "5")`).
 */
export function questReward(
	quest: QuestLean | null,
	bp: BattlepassStatus
): QuestReward {
	const reward = Math.trunc(quest?.reward ?? 0);
	if (battlepassOpen(bp)) {
		return reward > 0
			? { battlepassXp: reward, gems: 0, xp: QUESTS.battlepass.xp }
			: { battlepassXp: 0, gems: 0, xp: 0 };
	}
	const tier = reward === QUESTS.normalReward ? QUESTS.normal : QUESTS.hard;
	return { battlepassXp: 0, gems: tier.gems, xp: tier.xp };
}
